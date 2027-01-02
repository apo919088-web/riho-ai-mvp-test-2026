import { compareSourceVersion } from "./source-versioning";
import { DurableObject } from "cloudflare:workers";
import { Lifecycle, type LifecycleJobContext, type LifecycleJobOutcome } from "agents/lifecycle";
import type { Env } from "./types";
import type { VectorDB } from "@ruvector/wasm";
import {
  embedRihoText,
  RIHO_EMBEDDING_DIMENSIONS,
  RIHO_EMBEDDING_MODEL,
} from "./riho-embeddings";

export type AgentTaskKind = "research_quality";
export type AgentTaskStatus = "queued" | "running" | "completed" | "failed";

export interface AgentTaskRecord {
  id: string;
  kind: AgentTaskKind;
  input_hash: string;
  status: AgentTaskStatus;
  created_at: number;
  updated_at: number;
  expires_at: number;
}

const TASK_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ACTIVE_TASKS = 100;
const MAX_RETAINED_TASKS = 500;
const TASK_ID_PATTERN = /^[a-zA-Z0-9_-]{16,80}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const EXPIRY_JOB_ID = "riho-agent-state-expiry";
const VECTOR_MODEL_ID = RIHO_EMBEDDING_MODEL;
const VECTOR_DIMENSIONS = RIHO_EMBEDDING_DIMENSIONS;
const MAX_VECTOR_ROWS = 500;
const VECTOR_ID_PATTERN = /^[a-zA-Z0-9_-]{16,100}$/;
const VECTOR_NAMESPACE_PATTERN = /^[a-zA-Z0-9:_-]{1,80}$/;
const VECTOR_SOURCE_ID_PATTERN = /^[a-zA-Z0-9:_-]{1,120}$/;
const VECTOR_LANGUAGE_PATTERN = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,3}$/;
const SOURCE_HASH_PATTERN = /^[a-f0-9]{64}$/i;
const SOURCE_VERSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_SOURCE_VERSION_ROWS = 10_000;
const VECTOR_SOURCE_TYPES = new Set(["research_source", "project_note", "agent_memory"]);

export interface RihoVectorMetadata {
  namespace: string;
  source_type: "research_source" | "project_note" | "agent_memory";
  source_id: string;
  language?: string;
}

interface StoredVectorRow {
  id: string;
  embedding: ArrayBuffer | ArrayBufferView;
  metadata_json: string;
}

function vectorToBytes(vector: Float32Array): Uint8Array {
  return new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength).slice();
}

function vectorFromBytes(value: ArrayBuffer | ArrayBufferView): Float32Array {
  const bytes = value instanceof ArrayBuffer
    ? new Uint8Array(value.slice(0))
    : new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice();
  if (bytes.byteLength !== VECTOR_DIMENSIONS * Float32Array.BYTES_PER_ELEMENT) {
    throw new Error("INVALID_STORED_VECTOR_BYTES");
  }
  return new Float32Array(bytes.buffer, bytes.byteOffset, VECTOR_DIMENSIONS);
}

/**
 * Private SQLite-backed task metadata substrate with the Cloudflare Agents
 * Lifecycle installed. Lifecycle owns the Durable Object alarm; expiry work
 * is therefore queued as a Lifecycle job instead of calling setAlarm().
 *
 * Only task metadata and a SHA-256 input fingerprint are persisted. Prompts,
 * chat messages, credentials, research documents, and personal data are not.
 * No public route exposes this object before authentication and authorization.
 */
export class RihoAgentState extends DurableObject<Env> {
  readonly lifecycle = Lifecycle.install(this);
  private vectorIndexPromise?: Promise<VectorDB>;

  /** Lifecycle startup replaces constructor-side async initialization. */
  async onStart(): Promise<void> {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS agent_tasks (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind = 'research_quality'),
        input_hash TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(
      "CREATE INDEX IF NOT EXISTS idx_agent_tasks_expiry ON agent_tasks(expires_at)",
    );
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS agent_vectors (
        id TEXT PRIMARY KEY,
        namespace TEXT NOT NULL,
        source_type TEXT NOT NULL CHECK (source_type IN ('research_source', 'project_note', 'agent_memory')),
        source_id TEXT NOT NULL,
        language TEXT,
        embedding BLOB NOT NULL,
        metadata_json TEXT NOT NULL,
        model_id TEXT NOT NULL,
        dimensions INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(
      "CREATE INDEX IF NOT EXISTS idx_agent_vectors_namespace ON agent_vectors(namespace)",
    );
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS research_source_versions (
        url_hash TEXT PRIMARY KEY,
        content_hash TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_checked_at INTEGER NOT NULL,
        last_changed_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec("CREATE INDEX IF NOT EXISTS idx_research_source_versions_expiry ON research_source_versions(expires_at)");
    await this.scheduleNextExpiry();
  }

  /** Lifecycle-owned durable job; do not define alarm() on this class. */
  async onJob({ job }: LifecycleJobContext): Promise<LifecycleJobOutcome> {
    if (job.fn !== "expireAgentTasks") return;
    const now = Date.now();
    const expiredTasks = this.ctx.storage.sql
      .exec<{ id: string }>("SELECT id FROM agent_tasks WHERE expires_at <= ?", now)
      .toArray();
    for (const task of expiredTasks) {
      this.ctx.storage.sql.exec("DELETE FROM agent_vectors WHERE namespace = ?", "research_" + task.id);
    }
    this.ctx.storage.sql.exec("DELETE FROM agent_tasks WHERE expires_at <= ?", now);
    // Rebuild HNSW from the surviving SQLite rows after removing expired namespaces.
    if (expiredTasks.length) this.vectorIndexPromise = undefined;
    await this.scheduleNextExpiry();
  }

  /** Persist only hashes and timestamps for public-source change detection; never source text or URLs. */
  async recordSourceVersion(urlHash: string, contentHash: string, checkedAt = Date.now()): Promise<{
    state: "first_seen" | "unchanged" | "changed";
    firstSeenAt: number;
    lastCheckedAt: number;
    lastChangedAt: number;
  } | { error: "INVALID_SOURCE_VERSION_METADATA" }> {
    await this.lifecycle.start();
    if (!SOURCE_HASH_PATTERN.test(urlHash) || !SOURCE_HASH_PATTERN.test(contentHash) ||
        !Number.isSafeInteger(checkedAt) || checkedAt < 0) {
      return { error: "INVALID_SOURCE_VERSION_METADATA" };
    }
    const now = checkedAt;
    const expiresAt = now + SOURCE_VERSION_TTL_MS;
    this.ctx.storage.sql.exec("DELETE FROM research_source_versions WHERE expires_at <= ?", now);
    const previous = this.ctx.storage.sql.exec<{
      content_hash: string; first_seen_at: number; last_checked_at: number; last_changed_at: number;
    }>("SELECT content_hash, first_seen_at, last_checked_at, last_changed_at FROM research_source_versions WHERE url_hash = ?", urlHash.toLowerCase()).toArray()[0];
    if (!previous) {
      const count = this.ctx.storage.sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM research_source_versions").toArray()[0]?.count ?? 0;
      if (count >= MAX_SOURCE_VERSION_ROWS) {
        this.ctx.storage.sql.exec("DELETE FROM research_source_versions WHERE url_hash IN (SELECT url_hash FROM research_source_versions ORDER BY last_checked_at ASC LIMIT 100)");
      }
      this.ctx.storage.sql.exec(
        "INSERT INTO research_source_versions (url_hash, content_hash, first_seen_at, last_checked_at, last_changed_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
        urlHash.toLowerCase(), contentHash.toLowerCase(), now, now, now, expiresAt,
      );
      return { state: "first_seen", firstSeenAt: now, lastCheckedAt: now, lastChangedAt: now };
    }
    const versionState = compareSourceVersion(previous.content_hash, contentHash);
    const changed = versionState === "changed";
    const lastChangedAt = changed ? now : previous.last_changed_at;
    this.ctx.storage.sql.exec(
      "UPDATE research_source_versions SET content_hash = ?, last_checked_at = ?, last_changed_at = ?, expires_at = ? WHERE url_hash = ?",
      contentHash.toLowerCase(), now, lastChangedAt, expiresAt, urlHash.toLowerCase(),
    );
    return {
      state: changed ? "changed" : "unchanged",
      firstSeenAt: previous.first_seen_at,
      lastCheckedAt: now,
      lastChangedAt,
    };
  }

  async createTask(
    id: string,
    kind: AgentTaskKind,
    inputHash: string,
  ): Promise<{ created: boolean; task?: AgentTaskRecord; error?: string }> {
    await this.lifecycle.start();
    if (!TASK_ID_PATTERN.test(id)) {
      return { created: false, error: "INVALID_TASK_ID" };
    }
    if (kind !== "research_quality" || !SHA256_PATTERN.test(inputHash)) {
      return { created: false, error: "INVALID_TASK_METADATA" };
    }

    const now = Date.now();
    const expiresAt = now + TASK_TTL_MS;
    this.ctx.storage.sql.exec(
      "DELETE FROM agent_tasks WHERE expires_at <= ?",
      now,
    );

    const active = this.ctx.storage.sql
      .exec<{ count: number }>(
        "SELECT COUNT(*) AS count FROM agent_tasks WHERE status IN ('queued', 'running') AND expires_at > ?",
        now,
      )
      .toArray()[0]?.count ?? 0;
    if (active >= MAX_ACTIVE_TASKS) {
      return { created: false, error: "TASK_CAP_REACHED" };
    }

    const retained = this.ctx.storage.sql
      .exec<{ count: number }>("SELECT COUNT(*) AS count FROM agent_tasks")
      .toArray()[0]?.count ?? 0;
    if (retained >= MAX_RETAINED_TASKS) {
      return { created: false, error: "TASK_STORAGE_CAP_REACHED" };
    }

    try {
      this.ctx.storage.sql.exec(
        "INSERT INTO agent_tasks (id, kind, input_hash, status, created_at, updated_at, expires_at) VALUES (?, ?, ?, 'queued', ?, ?, ?)",
        id, kind, inputHash.toLowerCase(), now, now, expiresAt,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("UNIQUE constraint failed: agent_tasks.id")) {
        return { created: false, error: "TASK_ALREADY_EXISTS" };
      }
      throw error;
    }

    await this.scheduleNextExpiry();
    const task = await this.getTaskAfterStart(id);
    return { created: true, task: task ?? undefined };
  }

  async getTask(id: string): Promise<AgentTaskRecord | null> {
    await this.lifecycle.start();
    return this.getTaskAfterStart(id);
  }

  async updateTaskStatus(
    id: string,
    next: AgentTaskStatus,
  ): Promise<boolean> {
    await this.lifecycle.start();
    if (!TASK_ID_PATTERN.test(id)) return false;
    if (next !== "running" && next !== "completed" && next !== "failed") {
      return false;
    }

    const current = await this.getTaskAfterStart(id);
    if (!current) return false;
    const allowed =
      (current.status === "queued" && next === "running") ||
      (current.status === "running" && (next === "completed" || next === "failed"));
    if (!allowed) return false;

    const now = Date.now();
    const result = this.ctx.storage.sql.exec(
      "UPDATE agent_tasks SET status = ?, updated_at = ? WHERE id = ? AND status = ? AND expires_at > ?",
      next, now, id, current.status, now,
    );
    return result.rowsWritten === 1;
  }

  /**
   * Persist a vector and its non-content metadata in this Durable Object's
   * SQLite store. The index itself is in-memory and rebuilt from SQLite after
   * an isolate restart. Raw text, prompts, and chat content are never stored.
   */
  async upsertVector(
    id: string,
    input: number[] | Float32Array,
    metadata: RihoVectorMetadata,
  ): Promise<{ stored: boolean; error?: string }> {
    await this.lifecycle.start();
    if (!VECTOR_ID_PATTERN.test(id)) return { stored: false, error: "INVALID_VECTOR_ID" };
    if (!(Array.isArray(input) || input instanceof Float32Array) || input.length !== VECTOR_DIMENSIONS) {
      return { stored: false, error: "INVALID_VECTOR_DIMENSIONS" };
    }

    const vector = Float32Array.from(input);
    if (vector.some((value) => !Number.isFinite(value))) {
      return { stored: false, error: "INVALID_VECTOR_VALUES" };
    }
    if (
      !metadata ||
      typeof metadata !== "object" ||
      typeof metadata.namespace !== "string" ||
      !VECTOR_NAMESPACE_PATTERN.test(metadata.namespace) ||
      !VECTOR_SOURCE_TYPES.has(metadata.source_type) ||
      typeof metadata.source_id !== "string" ||
      !VECTOR_SOURCE_ID_PATTERN.test(metadata.source_id) ||
      (metadata.language !== undefined &&
        (typeof metadata.language !== "string" || !VECTOR_LANGUAGE_PATTERN.test(metadata.language)))
    ) {
      return { stored: false, error: "INVALID_VECTOR_METADATA" };
    }

    const normalizedMetadata: RihoVectorMetadata = {
      namespace: metadata.namespace,
      source_type: metadata.source_type,
      source_id: metadata.source_id,
      ...(metadata.language ? { language: metadata.language } : {}),
    };
    const metadataJson = JSON.stringify(normalizedMetadata);
    if (metadataJson.length > 512) return { stored: false, error: "VECTOR_METADATA_TOO_LARGE" };

    const exists = this.ctx.storage.sql
      .exec<{ id: string }>("SELECT id FROM agent_vectors WHERE id = ?", id)
      .toArray().length > 0;
    const count = this.ctx.storage.sql
      .exec<{ count: number }>("SELECT COUNT(*) AS count FROM agent_vectors")
      .toArray()[0]?.count ?? 0;
    if (!exists && count >= MAX_VECTOR_ROWS) {
      return { stored: false, error: "VECTOR_STORAGE_CAP_REACHED" };
    }

    const index = await this.getVectorIndex();
    const now = Date.now();
    try {
      this.ctx.storage.sql.exec(
        `INSERT INTO agent_vectors
          (id, namespace, source_type, source_id, language, embedding, metadata_json, model_id, dimensions, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
          namespace = excluded.namespace,
          source_type = excluded.source_type,
          source_id = excluded.source_id,
          language = excluded.language,
          embedding = excluded.embedding,
          metadata_json = excluded.metadata_json,
          model_id = excluded.model_id,
          dimensions = excluded.dimensions,
          updated_at = excluded.updated_at`,
        id,
        normalizedMetadata.namespace,
        normalizedMetadata.source_type,
        normalizedMetadata.source_id,
        normalizedMetadata.language ?? null,
        vectorToBytes(vector),
        metadataJson,
        VECTOR_MODEL_ID,
        VECTOR_DIMENSIONS,
        now,
        now,
      );
      index.delete(id);
      index.insert(vector, id, normalizedMetadata);
      return { stored: true };
    } catch (error) {
      this.vectorIndexPromise = undefined;
      throw error;
    }
  }

  /** Embed transient text with Workers AI, then persist only its vector. */
  async upsertTextVector(
    id: string,
    text: string,
    metadata: RihoVectorMetadata,
  ): Promise<{ stored: boolean; error?: string }> {
    await this.lifecycle.start();
    const vector = await embedRihoText(this.env.AI, text);
    return this.upsertVector(id, vector, metadata);
  }

  /** Embed a query transiently and search its namespace without storing the query. */
  async searchTextVectors(
    text: string,
    namespace: string,
    limit = 10,
  ): Promise<Array<{ id: string; distance: number; metadata: RihoVectorMetadata }>> {
    await this.lifecycle.start();
    const vector = await embedRihoText(this.env.AI, text);
    return this.searchVectors(vector, namespace, limit);
  }

  /** Search only within the requested namespace; lower distance is better. */
  async searchVectors(
    query: number[] | Float32Array,
    namespace: string,
    limit = 10,
  ): Promise<Array<{ id: string; distance: number; metadata: RihoVectorMetadata }>> {
    await this.lifecycle.start();
    if (
      !(Array.isArray(query) || query instanceof Float32Array) ||
      query.length !== VECTOR_DIMENSIONS ||
      !query.every((value) => Number.isFinite(value)) ||
      !VECTOR_NAMESPACE_PATTERN.test(namespace) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 20
    ) {
      return [];
    }

    const index = await this.getVectorIndex();
    const hits = index.search(Float32Array.from(query), MAX_VECTOR_ROWS);
    const rows = this.ctx.storage.sql
      .exec<{ id: string; namespace: string; metadata_json: string }>(
        "SELECT id, namespace, metadata_json FROM agent_vectors WHERE model_id = ? AND dimensions = ?",
        VECTOR_MODEL_ID,
        VECTOR_DIMENSIONS,
      )
      .toArray();
    const metadataById = new Map(rows.map((row) => [row.id, row]));

    return hits
      .map((hit) => {
        const row = metadataById.get(hit.id);
        if (!row || row.namespace !== namespace) return null;
        return {
          id: hit.id,
          distance: hit.score,
          metadata: JSON.parse(row.metadata_json) as RihoVectorMetadata,
        };
      })
      .filter((hit): hit is { id: string; distance: number; metadata: RihoVectorMetadata } => hit !== null)
      .slice(0, limit);
  }

  async deleteVector(id: string, namespace: string): Promise<boolean> {
    await this.lifecycle.start();
    if (!VECTOR_ID_PATTERN.test(id) || !VECTOR_NAMESPACE_PATTERN.test(namespace)) return false;
    const index = await this.getVectorIndex();
    const result = this.ctx.storage.sql.exec(
      "DELETE FROM agent_vectors WHERE id = ? AND namespace = ?",
      id,
      namespace,
    );
    if (result.rowsWritten !== 1) return false;
    index.delete(id);
    return true;
  }

  /** Delete every vector in one isolated research-run namespace. */
  async deleteVectorNamespace(namespace: string): Promise<number> {
    await this.lifecycle.start();
    if (!VECTOR_NAMESPACE_PATTERN.test(namespace)) return 0;
    const ids = this.ctx.storage.sql
      .exec<{ id: string }>("SELECT id FROM agent_vectors WHERE namespace = ?", namespace)
      .toArray().map((row) => row.id);
    if (!ids.length) return 0;
    let index: VectorDB | undefined;
    try { index = await this.getVectorIndex(); }
    catch { this.vectorIndexPromise = undefined; }
    if (index) for (const id of ids) index.delete(id);
    const result = this.ctx.storage.sql.exec("DELETE FROM agent_vectors WHERE namespace = ?", namespace);
    return result.rowsWritten;
  }
  private async getVectorIndex(): Promise<VectorDB> {
    if (!this.vectorIndexPromise) {
      this.vectorIndexPromise = (async () => {
        const { createRihoVectorIndex } = await import("./ruvector-wasm");
        const index = await createRihoVectorIndex(VECTOR_DIMENSIONS);
        const rows = this.ctx.storage.sql
          .exec<Record<string, SqlStorageValue>>(
            "SELECT id, embedding, metadata_json FROM agent_vectors WHERE model_id = ? AND dimensions = ? ORDER BY created_at ASC",
            VECTOR_MODEL_ID,
            VECTOR_DIMENSIONS,
          )
          .toArray() as unknown as StoredVectorRow[];
        for (const row of rows) {
          const vector = vectorFromBytes(row.embedding);
          const metadata = JSON.parse(row.metadata_json) as RihoVectorMetadata;
          index.insert(vector, row.id, metadata);
        }
        return index;
      })();
    }

    try {
      return await this.vectorIndexPromise;
    } catch (error) {
      this.vectorIndexPromise = undefined;
      throw error;
    }
  }

  private async getTaskAfterStart(id: string): Promise<AgentTaskRecord | null> {
    if (!TASK_ID_PATTERN.test(id)) return null;
    const row = this.ctx.storage.sql
      .exec(
        "SELECT id, kind, input_hash, status, created_at, updated_at, expires_at FROM agent_tasks WHERE id = ? AND expires_at > ?",
        id, Date.now(),
      )
      .toArray()[0] as unknown as AgentTaskRecord | undefined;
    return row ?? null;
  }

  /** Keep expiry cleanup in the SDK's shared, durable alarm queue. */
  private async scheduleNextExpiry(): Promise<void> {
    const now = Date.now();
    const next = this.ctx.storage.sql
      .exec<{ expires_at: number | null }>(
        "SELECT MIN(expires_at) AS expires_at FROM agent_tasks WHERE expires_at > ?",
        now,
      )
      .toArray()[0]?.expires_at;

    if (typeof next === "number") {
      await this.lifecycle.jobs.push({
        id: EXPIRY_JOB_ID,
        fn: "expireAgentTasks",
        time: next,
        retry: { maxAttempts: 5 },
      });
    } else {
      await this.lifecycle.jobs.cancel(EXPIRY_JOB_ID);
    }
  }
}
