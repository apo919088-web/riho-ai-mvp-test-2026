/**
 * RIHO AI chat frontend.
 * Persists completed conversation messages locally and renders all message
 * content as text (never as HTML).
 */

const chatMessages = document.getElementById("chat-messages");
const userInput = document.getElementById("user-input");
const sendButton = document.getElementById("send-button");
const researchButton = document.getElementById("research-button");
const typingIndicator = document.getElementById("typing-indicator");

const STORAGE_KEY = "riho-ai-conversations-v1";
const LEGACY_STORAGE_KEY = "riho-ai-chat-history-v1";
const WELCOME_MESSAGE = {
  role: "assistant",
  content: "Merhaba! Ben RIHO AI. Sana nasıl yardımcı olabilirim?",
};

let conversations = [];
let currentConversationId = "";
let chatHistory = [];
let isProcessing = false;

const ASSISTANT_SETTINGS_KEY = "riho-ai-assistant-settings-v1";
const TASKS_STORAGE_KEY = "riho-ai-tasks-v1";
let assistantSettings = { mode: "personal", responseStyle: "balanced", language: "auto" };
let assistantTasks = [];
let researchDocumentEvidence = [];
let researchDocumentQuery = "";

function loadAssistantWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem(ASSISTANT_SETTINGS_KEY) || "null");
    if (saved && ["personal", "business"].includes(saved.mode) &&
        ["balanced", "concise", "detailed"].includes(saved.responseStyle) &&
        ["auto", "tr", "en"].includes(saved.language)) {
      assistantSettings = saved;
      document.getElementById("save-preferences").checked = true;
    }
  } catch (error) {
    console.warn("Could not load assistant preferences:", error);
  }
  document.getElementById("assistant-mode").value = assistantSettings.mode;
  document.getElementById("response-style").value = assistantSettings.responseStyle;
  document.getElementById("preferred-language").value = assistantSettings.language;
  try {
    const savedTasks = JSON.parse(localStorage.getItem(TASKS_STORAGE_KEY) || "[]");
    if (Array.isArray(savedTasks)) {
      assistantTasks = savedTasks
        .filter((task) => task && typeof task.id === "string" &&
          typeof task.text === "string" && typeof task.done === "boolean")
        .slice(0, 100);
    }
  } catch (error) {
    console.warn("Could not load assistant tasks:", error);
  }
  renderAssistantTasks();
}

function updateAssistantSettings() {
  assistantSettings = {
    mode: document.getElementById("assistant-mode").value,
    responseStyle: document.getElementById("response-style").value,
    language: document.getElementById("preferred-language").value,
  };
  if (document.getElementById("save-preferences").checked) {
    try {
      localStorage.setItem(ASSISTANT_SETTINGS_KEY, JSON.stringify(assistantSettings));
    } catch (error) {
      console.warn("Could not save assistant preferences:", error);
    }
  } else {
    localStorage.removeItem(ASSISTANT_SETTINGS_KEY);
  }
}

function getAssistantRequestOptions() {
  return {
    assistant_mode: assistantSettings.mode,
    response_style: assistantSettings.responseStyle,
    preferred_language: assistantSettings.language,
  };
}

function persistAssistantTasks() {
  try {
    localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(assistantTasks.slice(0, 100)));
  } catch (error) {
    console.warn("Could not save assistant tasks:", error);
  }
}

function renderAssistantTasks() {
  const list = document.getElementById("task-list");
  if (!list) return;
  list.replaceChildren();
  for (const task of assistantTasks) {
    const item = document.createElement("li");
    if (task.done) item.classList.add("done");
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = task.done;
    toggle.setAttribute("aria-label", task.done ? "Görevi tamamlanmadı olarak işaretle" : "Görevi tamamlandı olarak işaretle");
    toggle.addEventListener("change", () => {
      task.done = toggle.checked;
      persistAssistantTasks();
      renderAssistantTasks();
    });
    const label = document.createElement("span");
    label.textContent = task.text;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Sil";
    remove.setAttribute("aria-label", "Görevi sil: " + task.text);
    remove.addEventListener("click", () => {
      assistantTasks = assistantTasks.filter((entry) => entry.id !== task.id);
      persistAssistantTasks();
      renderAssistantTasks();
    });
    item.append(toggle, label, remove);
    list.appendChild(item);
  }
}

function addAssistantTask() {
  const input = document.getElementById("task-input");
  const text = input.value.trim();
  if (!text || assistantTasks.length >= 100) return;
  assistantTasks.unshift({
    id: "task-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
    text: text.slice(0, 180),
    done: false,
  });
  input.value = "";
  persistAssistantTasks();
  renderAssistantTasks();
}

function createConversationRecord(messages = [WELCOME_MESSAGE]) {
  return {
    id: createConversationId(),
    title: "Yeni sohbet",
    messages: messages.slice(-100),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function createConversationId() {
  return "chat-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

function validMessages(messages) {
  return Array.isArray(messages) && messages.length > 0 &&
    messages.every((item) => item && ["user", "assistant"].includes(item.role) &&
      typeof item.content === "string");
}

function loadConversations() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.conversations)) {
        conversations = parsed.conversations
          .filter((item) => item && typeof item.id === "string" && validMessages(item.messages))
          .slice(0, 50);
        currentConversationId = conversations.some((item) => item.id === parsed.currentId)
          ? parsed.currentId
          : conversations[0]?.id || "";
      }
    } else {
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        const messages = JSON.parse(legacy);
        if (validMessages(messages)) conversations = [createConversationRecord(messages)];
      }
    }
  } catch (error) {
    console.warn("Could not load saved conversations:", error);
  }

  if (!conversations.length) conversations = [createConversationRecord()];
  if (!currentConversationId || !conversations.some((item) => item.id === currentConversationId)) {
    currentConversationId = conversations[0].id;
  }
  const active = conversations.find((item) => item.id === currentConversationId);
  chatHistory = active ? active.messages.slice(-100) : [WELCOME_MESSAGE];
  persistConversations();
}

function persistConversations() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      currentId: currentConversationId,
      conversations: conversations.slice(0, 50),
    }));
  } catch (error) {
    console.warn("Could not save conversations:", error);
  }
}

function saveChatHistory() {
  const active = conversations.find((item) => item.id === currentConversationId);
  if (!active) return;
  active.messages = chatHistory.slice(-100);
  active.updatedAt = Date.now();
  const firstUserMessage = chatHistory.find((item) => item.role === "user");
  active.title = firstUserMessage
    ? firstUserMessage.content.trim().slice(0, 42) || "Yeni sohbet"
    : "Yeni sohbet";
  conversations.sort((a, b) => b.updatedAt - a.updatedAt);
  persistConversations();
  renderConversationOptions();
}

function renderConversationOptions() {
  const selector = document.getElementById("conversation-select");
  if (!selector) return;
  selector.replaceChildren();
  for (const conversation of conversations) {
    const option = document.createElement("option");
    option.value = conversation.id;
    option.textContent = conversation.title;
    selector.appendChild(option);
  }
  selector.value = currentConversationId;
}

function renderChatHistory() {
  chatMessages.replaceChildren();
  for (const message of chatHistory) addMessageToChat(message.role, message.content);
  renderConversationOptions();
}

function startNewConversation() {
  if (isProcessing) return;
  researchDocumentEvidence = [];
  researchDocumentQuery = "";
  const conversation = createConversationRecord();
  conversations.unshift(conversation);
  currentConversationId = conversation.id;
  chatHistory = conversation.messages.slice();
  persistConversations();
  renderChatHistory();
  userInput.value = "";
  userInput.focus();
}

function switchConversation(conversationId) {
  if (isProcessing || !conversations.some((item) => item.id === conversationId)) return;
  researchDocumentEvidence = [];
  researchDocumentQuery = "";
  currentConversationId = conversationId;
  const active = conversations.find((item) => item.id === currentConversationId);
  chatHistory = active.messages.slice(-100);
  persistConversations();
  renderChatHistory();
}

function deleteCurrentConversation() {
  if (isProcessing) return;
  const dialog = document.getElementById("delete-chat-dialog");
  if (dialog && typeof dialog.showModal === "function") {
    dialog.showModal();
    return;
  }
  // Compatibility fallback for browsers without the HTML dialog API.
  if (window.confirm("Bu sohbeti silmek istediğine emin misin? Bu işlem geri alınamaz.")) {
    confirmDeleteCurrentConversation();
  }
}

function confirmDeleteCurrentConversation() {
  if (isProcessing || !conversations.some((item) => item.id === currentConversationId)) return;
  if (conversations.length === 1) {
    chatHistory = [WELCOME_MESSAGE];
    const only = conversations[0];
    only.title = "Yeni sohbet";
    only.messages = chatHistory.slice();
    only.updatedAt = Date.now();
  } else {
    conversations = conversations.filter((item) => item.id !== currentConversationId);
    currentConversationId = conversations[0].id;
    chatHistory = conversations[0].messages.slice(-100);
  }
  persistConversations();
  renderChatHistory();
}

/**
 * Keep the full conversation in local storage, but send only a bounded recent
 * context to the API so long-running chats cannot exceed the Worker body limit.
 */
function buildRequestMessages(messages, maxBytes = 48_000) {
  const selected = [];
  let usedBytes = new TextEncoder().encode('{"messages":[]}').byteLength;

  // Old local conversations can contain very long assistant reports or empty
  // legacy entries. The Worker accepts at most 12,000 characters per message.
  // Skip invalid/oversized history entries instead of rejecting the whole request.
  for (let index = messages.length - 1; index >= 0 && selected.length < 40; index--) {
    const message = messages[index];
    if (!message || !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" || message.content.trim().length === 0 ||
        message.content.length > 12_000) {
      continue;
    }

    const safeMessage = { role: message.role, content: message.content };
    const entryBytes = new TextEncoder().encode(JSON.stringify(safeMessage)).byteLength + 1;
    if (usedBytes + entryBytes > maxBytes) continue;
    selected.unshift(safeMessage);
    usedBytes += entryBytes;
  }

  return selected;
}


function getResearchDocumentPayload() {
  let remainingChars = 25_000;
  let remainingBytes = 50_000;
  const payload = [];
  for (const document of researchDocumentEvidence.slice(-4)) {
    const pages = [];
    const unreadPages = new Set(Array.isArray(document.unread_pages) ? document.unread_pages : []);
    let truncated = document.partial === true;
    for (const page of document.pages || []) {
      let text = "";
      for (const character of page.text || "") {
        const bytes = new TextEncoder().encode(character).byteLength;
        if (remainingChars <= 0 || remainingBytes < bytes) {
          truncated = true;
          unreadPages.add(page.pageNumber);
          break;
        }
        text += character;
        remainingChars--;
        remainingBytes -= bytes;
      }
      if (text.trim()) pages.push({ pageNumber: page.pageNumber, text });
      if (remainingChars <= 0 || remainingBytes <= 0) {
        truncated = true;
        break;
      }
    }
    if (pages.length) payload.push({
      title: document.title,
      url: document.url,
      total_pages: document.total_pages,
      pages,
      partial: truncated || pages.length < document.total_pages,
      unread_pages: [...unreadPages].sort((a, b) => a - b),
    });
    if (remainingChars <= 0 || remainingBytes <= 0) break;
  }
  return payload;
}

userInput.addEventListener("input", function () {
  this.style.height = "auto";
  this.style.height = this.scrollHeight + "px";
});

userInput.addEventListener("keydown", function (event) {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});

sendButton.addEventListener("click", sendMessage);
researchButton.title = "Web’de araştır. Açık araştırma istekleri Gönder düğmesiyle de otomatik araştırılır.";
researchButton.addEventListener("click", researchWeb);

loadAssistantWorkspace();
for (const id of ["assistant-mode", "response-style", "preferred-language", "save-preferences"]) {
  document.getElementById(id).addEventListener("change", updateAssistantSettings);
}
document.getElementById("add-task-button").addEventListener("click", addAssistantTask);
document.getElementById("task-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter") addAssistantTask();
});

loadConversations();
renderChatHistory();

document.getElementById("new-chat-button").addEventListener("click", startNewConversation);
document.getElementById("conversation-select").addEventListener("change", (event) => {
  switchConversation(event.target.value);
});
document.getElementById("delete-chat-button").addEventListener("click", deleteCurrentConversation);
const deleteDialog = document.getElementById("delete-chat-dialog");
document.getElementById("confirm-delete-chat-button").addEventListener("click", () => {
  if (deleteDialog?.open) deleteDialog.close();
  confirmDeleteCurrentConversation();
});
document.getElementById("cancel-delete-chat-button").addEventListener("click", () => {
  if (deleteDialog?.open) deleteDialog.close();
});

async function researchWeb() {
  const query = userInput.value.trim();
  if (!query || isProcessing) return;
  if (researchDocumentQuery !== query) {
    researchDocumentEvidence = [];
    researchDocumentQuery = query;
  }

  let autoReadCandidate = null;
  const normalizedQuery = query.toLocaleLowerCase("tr-TR");
  const requestsPdfReading = /(pdf|şartname|ek-1|ek 1|belge)/u.test(normalizedQuery) &&
    /(oku|incele|analiz|çıkar|sayfa)/u.test(normalizedQuery);

  isProcessing = true;
  userInput.disabled = true;
  researchButton.disabled = true;
  sendButton.disabled = true;
  typingIndicator.classList.add("visible");

  try {
    const researchMessages = [
      ...chatHistory,
      { role: "user", content: query },
    ].slice(-100);
    const documentPayload = getResearchDocumentPayload();

    const response = await fetch("/api/research", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, messages: buildRequestMessages(researchMessages, documentPayload.length ? 6_000 : 46_000), documents: documentPayload, ...getAssistantRequestOptions() }),
      // Research includes multiple external-source stages; fail visibly rather
      // than leaving the interface waiting indefinitely on a stalled request.
      signal: AbortSignal.timeout(180_000),
    });
    const data = await response.json();

    if (!response.ok) {
      const providerStatus = Number.isInteger(data.provider_status) ? " (Tavily HTTP " + data.provider_status + ")" : "";
      const message = data.research_status === "not_configured"
        ? "Web araştırması şu anda etkin değil. Sunucu Tavily anahtarını algılayamadı. Preview ortamının Secret ayarlarını ve son dağıtımını kontrol edin."
        : (data.error || "Araştırma isteği başarısız oldu.") + providerStatus;
      addMessageToChat("assistant", message);
      return;
    }

    chatHistory.push({ role: "user", content: query });
    const answer = typeof data.response === "string" && data.response.trim()
      ? data.response
      : "Uygun bir yanıt oluşturulamadı. Kaynakları aşağıda inceleyebilirsin.";
    chatHistory.push({ role: "assistant", content: answer });
    chatHistory = chatHistory.slice(-100);
    saveChatHistory();

    addMessageToChat("user", query);
    if (data.completion_status === "incomplete" || data.research_status === "incomplete_report") {
      addMessageToChat("assistant", "⚠️ ARAŞTIRMA TAMAMLANMADI. Aşağıdaki rapor kısmi olabilir; doğrulanmış nihai sonuç olarak kullanılmamalıdır.");
    }
    addMessageToChat("assistant", answer);

    const wrapper = document.createElement("div");
    wrapper.className = "message assistant-message";
    if (data.completion_status === "incomplete" || data.research_status === "incomplete_report") {
      const incomplete = document.createElement("p");
      incomplete.className = "source-note";
      incomplete.textContent = "UYARI: Bu araştırma raporu tamamlanmadı. Eksik bölümler doğrulanmış sonuç olarak kullanılmamalıdır.";
      wrapper.appendChild(incomplete);
    }

    const heading = document.createElement("p");
    heading.textContent = "Kullanılan web kaynakları (bağımsız doğrulama yapılmadı):";
    wrapper.appendChild(heading);

    if (Array.isArray(data.search_coverage)) {
      const coverageHeading = document.createElement("p");
      coverageHeading.textContent = "Arama kapsamı (arama sonuçlarıdır; iddiaların doğrulandığı anlamına gelmez):";
      wrapper.appendChild(coverageHeading);

      const coverageList = document.createElement("ul");
      coverageList.className = "source-list";
      const coverageLabels = {
        sources_selected: "Kaynak seçildi",
        no_results: "Sonuç bulunamadı",
        results_not_selected: "Sonuç bulundu, kaynak listesine alınmadı",
        search_failed: "Arama başarısız",
      };
      for (const [index, coverage] of data.search_coverage.entries()) {
        const item = document.createElement("li");
        const status = coverageLabels[coverage.status] || "Durum bilinmiyor";
        item.textContent = (index + 1) + ". " + coverage.query + " — " + status +
          " (" + Number(coverage.results_found || 0) + " sonuç, " +
          Number(coverage.selected_sources || 0) + " seçilen kaynak)";
        coverageList.appendChild(item);
      }
      wrapper.appendChild(coverageList);
    }

    const list = document.createElement("ul");
    list.className = "source-list";
    for (const [index, source] of (Array.isArray(data.sources) ? data.sources : []).entries()) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "[" + (index + 1) + "] " + (source.title || source.url);
      item.appendChild(link);

      const originIndexes = Array.isArray(source.query_indexes)
        ? source.query_indexes.filter((value) => Number.isInteger(value) && value >= 0 && value < (data.search_coverage || []).length)
        : [];
      if (originIndexes.length && Array.isArray(data.search_coverage)) {
        const origin = document.createElement("p");
        origin.className = "source-date";
        origin.textContent = "Bulunduğu arama konuları: " + originIndexes
          .map((value) => data.search_coverage[value]?.query || "")
          .filter(Boolean)
          .join(" · ");
        item.appendChild(origin);
      }

      if (isPdfSource(source) && source.extraction_status === "pdf_page_reader_required") {
        const readButton = document.createElement("button");
        readButton.type = "button";
        readButton.className = "pdf-read-button";
        readButton.textContent = "PDF'yi oku ve sayfa numaralarıyla yanıtla";
        readButton.addEventListener("click", () => readPdfSource(source, query, readButton));
        item.appendChild(readButton);
        const pdfIdentity = (String(source.title || "") + " " + String(source.url || ""))
          .toLocaleLowerCase("tr-TR")
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, "")
          .replace(/ı/g, "i");
        const wantsYekaSpecification = /yeka/u.test(normalizedQuery) && /şartname|sartname/u.test(normalizedQuery);
        const matchesRequestedDocument = !wantsYekaSpecification ||
          (/yeka/u.test(pdfIdentity) && /sartname|şartname/u.test(pdfIdentity));
        if (requestsPdfReading && matchesRequestedDocument && !documentPayload.length &&
            !researchDocumentEvidence.some((document) => document.url === source.url) &&
            !autoReadCandidate) {
          autoReadCandidate = { source, button: readButton };
        }
      } else if (isOfficialPageSource(source)) {
        const discoverButton = document.createElement("button");
        discoverButton.type = "button";
        discoverButton.className = "pdf-read-button";
        discoverButton.textContent = "Resmî sayfadaki PDF'leri bul";
        discoverButton.addEventListener("click", () => discoverOfficialPdfs(source, query, item, discoverButton));
        item.appendChild(discoverButton);
      }
      const sourceDate = document.createElement("p");
      sourceDate.className = "source-date";
      const extractionLabels = {
        extracted: "Tam metin okundu (sunucu tarafından çıkarıldı)",
        extracted_partial: "PDF'nin bazı sayfaları sunucu tarafından okundu; belge kısmi",
        attempted_failed: "Okuma denendi ancak başarısız oldu",
        not_attempted: "Henüz okunmadı",
        blocked_unsupported: "Güvenlik veya biçim nedeniyle işlenmedi",
        pdf_page_reader_required: "PDF sayfa okuyucusu bekliyor",
        pending: "Okuma sırası bekliyor",
      };
      const extractionStatus = extractionLabels[source.extraction_status] || source.extraction_status || "bilinmiyor";
      sourceDate.textContent = (source.source_type === "government_domain"
        ? "Kamu alan adı · yetkili birincil kaynak olduğu ayrıca doğrulanmalı · "
        : "İkincil kaynak · ") + (source.published_date
        ? "Yayınlanma / güncellenme tarihi (Tavily tespiti): " + source.published_date
        : "Yayınlanma tarihi tespit edilemedi.") + " · Metin çıkarımı: " + extractionStatus + " · Kanıt aşaması: " + (source.evidence_stage || "sınıflandırılmadı");
      item.appendChild(sourceDate);
      if (source.snippet) {
        const snippet = document.createElement("p");
        snippet.textContent = source.snippet;
        item.appendChild(snippet);
      }
      list.appendChild(item);
    }
    wrapper.appendChild(list);

    const note = document.createElement("p");
    note.className = "source-note";
    note.textContent = data.message || "Kaynaklar ayrıca doğrulanmalıdır.";
    wrapper.appendChild(note);
    chatMessages.appendChild(wrapper);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    userInput.value = "";
    userInput.style.height = "auto";
  } catch (error) {
    console.error("RIHO AI research error:", error);
    addMessageToChat("assistant", "Araştırma sırasında bağlantı sorunu oluştu. Lütfen tekrar dene.");
  } finally {
    typingIndicator.classList.remove("visible");
    isProcessing = false;
    userInput.disabled = false;
    researchButton.disabled = false;
    sendButton.disabled = false;
    userInput.focus();
  }

  if (autoReadCandidate) {
    userInput.value = query;
    await readPdfSource(autoReadCandidate.source, query, autoReadCandidate.button, { autoInclude: true });
  }
}


function isOfficialPageSource(source) {
  try {
    const url = new URL(source.url);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (host === "resmigazete.gov.tr" || host.endsWith(".resmigazete.gov.tr") || host.endsWith(".gov.tr")) &&
      !/\.pdf(?:$|[?#])/i.test(url.pathname + url.search);
  } catch { return false; }
}

async function discoverOfficialPdfs(source, query, item, button) {
  if (isProcessing) return;
  isProcessing = true;
  button.disabled = true;
  const original = button.textContent;
  button.textContent = "Resmî sayfa inceleniyor…";
  try {
    const response = await fetch("/api/discover-pdfs?url=" + encodeURIComponent(source.url));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Resmî sayfa açılamadı.");
    const list = document.createElement("ul");
    list.className = "source-list";
    for (const document of (Array.isArray(data.documents) ? data.documents : [])) {
      const entry = document.createElement("li");
      const link = document.createElement("a");
      link.href = document.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = document.title + " — PDF bağlantısını aç";
      entry.appendChild(link);
      const readButton = document.createElement("button");
      readButton.type = "button";
      readButton.className = "pdf-read-button";
      readButton.textContent = "Bu PDF'yi oku ve sayfa numaralarıyla yanıtla";
      readButton.addEventListener("click", () => readPdfSource({ title: document.title, url: document.url }, query, readButton));
      entry.appendChild(readButton);
      list.appendChild(entry);
    }
    if (data.documents?.length) {
      item.appendChild(list);
      button.textContent = "PDF bağlantıları bulundu";
    } else {
      button.textContent = "PDF bulunamadı";
      addMessageToChat("assistant", data.message || "Resmî sayfada ilgili PDF bağlantısı bulunamadı.");
    }
  } catch (error) {
    button.textContent = original;
    addMessageToChat("assistant", error instanceof Error ? error.message : "PDF bağlantıları bulunamadı.");
  } finally {
    isProcessing = false;
    button.disabled = false;
  }
}

function isPdfSource(source) {
  try {
    const url = new URL(source.url);
    const host = url.hostname.toLowerCase();
    const officialHost = host === "resmigazete.gov.tr" || host.endsWith(".resmigazete.gov.tr") || host.endsWith(".gov.tr");
    return url.protocol === "https:" && officialHost && (/\.pdf$/i.test(url.pathname) || /pdf/i.test(source.title || ""));
  } catch {
    return false;
  }
}

function extractPdfPageLayout(items) {
  const positioned = (Array.isArray(items) ? items : [])
    .filter((item) => item && typeof item.str === "string" && item.str.trim())
    .map((item) => {
      const transform = Array.isArray(item.transform) ? item.transform : [];
      return {
        text: item.str,
        x: Number(transform[4]) || 0,
        y: Number(transform[5]) || 0,
        width: Number(item.width) || 0,
        fontSize: Math.abs(Number(transform[3]) || Number(transform[0]) || 10),
      };
    })
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const rows = [];
  for (const item of positioned) {
    const tolerance = Math.max(1.8, Math.min(4, item.fontSize * 0.28));
    let row = rows.find((candidate) => Math.abs(candidate.y - item.y) <= tolerance);
    if (!row) {
      row = { y: item.y, items: [] };
      rows.push(row);
    }
    row.items.push(item);
  }

  return rows
    .sort((a, b) => b.y - a.y)
    .map((row) => {
      const cells = row.items.sort((a, b) => a.x - b.x);
      let line = "";
      let previous = null;
      for (const cell of cells) {
        if (previous) {
          const gap = cell.x - (previous.x + previous.width);
          line += gap >= Math.max(9, cell.fontSize * 1.15) ? "\t" : " ";
        }
        line += cell.text.trim();
        previous = cell;
      }
      return line.trim();
    })
    .filter(Boolean)
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

async function readPdfSource(source, query, button, options = {}) {
  if (isProcessing) return;
  if (!window.pdfjsLib) {
    addMessageToChat("assistant", "PDF okuyucu yüklenemedi. İnternet bağlantını kontrol edip sayfayı yenile.");
    return;
  }

  const autoInclude = options.autoInclude === true;
  let includeInResearchAfterRead = false;
  isProcessing = true;
  button.disabled = true;
  const originalLabel = button.textContent;
  button.textContent = "PDF indiriliyor ve okunuyor…";
  userInput.disabled = true;
  sendButton.disabled = true;
  researchButton.disabled = true;
  typingIndicator.classList.add("visible");

  try {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

    const pdfUrl = "/api/pdf?url=" + encodeURIComponent(source.url);
    let pdf;
    try {
      pdf = await window.pdfjsLib.getDocument({
        url: pdfUrl,
        disableStream: true,
        disableAutoFetch: true,
        rangeChunkSize: 256 * 1024,
      }).promise;
    } catch (rangeError) {
      const rangeMessage = rangeError instanceof Error ? rangeError.message : String(rangeError);
      if (!/502|range|server response|unexpected server/i.test(rangeMessage)) throw rangeError;
      button.textContent = "PDF tam dosya olarak yeniden deneniyor…";
      pdf = await window.pdfjsLib.getDocument({
        url: pdfUrl,
        disableRange: true,
        disableStream: false,
        disableAutoFetch: false,
      }).promise;
    }

    const pages = [];
    const unreadPages = [];
    let totalChars = 0;
    const maxPages = Math.min(pdf.numPages, 40);

    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
      if (totalChars >= 24_000) {
        for (let remaining = pageNumber; remaining <= maxPages; remaining++) unreadPages.push(remaining);
        break;
      }
      const page = await pdf.getPage(pageNumber);
      const pageContent = await page.getTextContent();
      const pageText = extractPdfPageLayout(pageContent.items);
      if (!pageText) {
        unreadPages.push(pageNumber);
        button.textContent = "OCR gerektiren sayfa bulundu: " + pageNumber;
        continue;
      }
      const remaining = 24_000 - totalChars;
      const clipped = pageText.slice(0, Math.min(4000, remaining));
      pages.push({ pageNumber, text: clipped });
      totalChars += clipped.length;
      if (clipped.length < pageText.length) unreadPages.push(pageNumber);
      button.textContent = "PDF okunuyor… " + pageNumber + "/" + maxPages;
    }

    if (pdf.numPages > maxPages) {
      for (let remaining = maxPages + 1; remaining <= pdf.numPages; remaining++) unreadPages.push(remaining);
    }
    if (!pages.length) {
      throw new Error("PDF'de seçilebilir metin bulunamadı. Taranmış sayfalar için OCR henüz desteklenmiyor.");
    }

    button.textContent = "RIHO AI belgeyi inceliyor…";
    const analysis = await fetch("/api/document", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        document_title: source.title || "Resmî PDF belgesi",
        document_url: source.url,
        total_pages: pdf.numPages,
        pages,
        unread_pages: [...new Set(unreadPages)].sort((a, b) => a - b),
      }),
      signal: AbortSignal.timeout(180_000),
    });
    const result = await analysis.json();
    if (!analysis.ok) throw new Error(result.error || "PDF analizi başarısız oldu.");

    const answer = typeof result.response === "string" && result.response.trim()
      ? result.response
      : "PDF metni çıkarıldı ancak RIHO AI yanıt oluşturamadı.";
    addMessageToChat("assistant", answer);
    chatHistory.push({ role: "assistant", content: answer });
    chatHistory = chatHistory.slice(-100);
    saveChatHistory();

    researchDocumentEvidence = researchDocumentEvidence.filter((document) => document.url !== source.url);
    researchDocumentEvidence.push({
      title: source.title || "Resmî PDF belgesi",
      url: source.url,
      total_pages: pdf.numPages,
      pages,
      partial: result.document?.partial === true,
      unread_pages: result.document?.pages_unread || unreadPages,
      trust_level: "client_supplied_unverified",
    });
    researchDocumentEvidence = researchDocumentEvidence.slice(-4);

    const pagesRead = Array.isArray(result.document?.pages_read) ? result.document.pages_read.length : pages.length;
    const pagesUnread = Array.isArray(result.document?.pages_unread) ? result.document.pages_unread : unreadPages;
    const serverVerifiedPdf = result.document_status === "server_extracted_verified" ||
      result.document_status === "server_extracted_partial";
    const note = serverVerifiedPdf
      ? "PDF, RIHO sunucusunun resmî dosyadan aldığı içerikle Cloudflare Browser Run üzerinde sayfa sayfa okundu. " +
        (result.document?.partial
          ? "Okunamayan veya kesilen sayfalar: " + (pagesUnread.length ? pagesUnread.join(", ") : "belirlenemedi") + ". OCR veya ek inceleme gerekir."
          : "Sayfa numaraları PDF görüntüleyici sırasına göre korundu.")
      : "ÖNEMLİ — DOĞRULANMAMIŞ BELGE METNİ: " +
        pagesRead + " / " + pdf.numPages + " sayfanın metni tarayıcıda çıkarıldı. Sunucu bu metni resmî PDF dosyasıyla karşılaştırmadı; bu nedenle bağımsız olarak doğrulanmış kanıt değildir. " +
        (result.document?.partial
          ? "Okunamayan veya kesilen sayfalar: " + (pagesUnread.length ? pagesUnread.join(", ") : "belirlenemedi") + ". OCR veya ek inceleme gerekir."
          : "Sayfa numaraları PDF görüntüleyici sırasıdır; taranmış sayfalar OCR olmadan okunamaz.");
    addMessageToChat("assistant", note);

    if (autoInclude) {
      includeInResearchAfterRead = true;
    } else {
      const includeButton = document.createElement("button");
      includeButton.type = "button";
      includeButton.className = "pdf-read-button";
      includeButton.textContent = "Bu PDF'yi ana araştırma raporuna dahil et";
      includeButton.addEventListener("click", () => {
        userInput.value = query;
        researchWeb();
      });
      chatMessages.appendChild(includeButton);
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }
  } catch (error) {
    console.error("RIHO AI PDF reading error:", error);
    addMessageToChat("assistant", error instanceof Error ? error.message : "PDF okunurken bir hata oluştu.");
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
    typingIndicator.classList.remove("visible");
    isProcessing = false;
    userInput.disabled = false;
    sendButton.disabled = false;
    researchButton.disabled = false;
    userInput.focus();
  }

  if (includeInResearchAfterRead) {
    userInput.value = query;
    await researchWeb();
  }
}

function shouldAutoResearch(message) {
  const normalized = String(message || "").toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/ı/g, "i");
  // Explicit research verbs/commands must use the web-research pipeline even
  // when the user presses the ordinary Send button or Enter on mobile.
  const explicitResearch = /\b(?:arastir|arastirma yap|webde ara|web'de ara|internette ara|kaynaklari tara|kaynaklari incele|guncel kaynaklari bul|look up|research|search the web|browse the web|find current sources)\b/u.test(normalized);
  // Requests to read/analyse an official PDF or specification are research
  // tasks too; route them through source discovery instead of ordinary chat.
  const documentResearch = /\b(?:pdf|sartname|ek-1|ek 1|belge|dokuman)\b/u.test(normalized) &&
    /\b(?:oku|okum|incele|analiz|cikar|sayfa|tara|read|review|analyse|analyze|extract)\b/u.test(normalized);
  return explicitResearch || documentResearch;
}

async function sendMessage() {
  const message = userInput.value.trim();
  if (!message || isProcessing) return;
  if (shouldAutoResearch(message)) {
    return researchWeb();
  }

  isProcessing = true;
  userInput.disabled = true;
  sendButton.disabled = true;

  chatHistory.push({ role: "user", content: message });
  chatHistory = chatHistory.slice(-100);
  saveChatHistory();
  addMessageToChat("user", message);

  userInput.value = "";
  userInput.style.height = "auto";
  typingIndicator.classList.add("visible");

  const assistantMessageEl = document.createElement("div");
  assistantMessageEl.className = "message assistant-message";
  const assistantTextEl = document.createElement("p");
  assistantMessageEl.appendChild(assistantTextEl);
  chatMessages.appendChild(assistantMessageEl);

  let responseText = "";

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: buildRequestMessages(chatHistory), ...getAssistantRequestOptions() }),
    });

    if (!response.ok) {
      let serverMessage = "";
      try {
        const errorBody = await response.clone().json();
        if (typeof errorBody.error === "string") serverMessage = errorBody.error;
      } catch {
        // Keep the diagnostic limited to the HTTP status if the body is not JSON.
      }
      throw new Error(
        "RIHO AI sunucu hatası (HTTP " + response.status + ")" +
        (serverMessage ? ": " + serverMessage : "")
      );
    }
    if (!response.body) throw new Error("Response body is unavailable");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finished = false;

    while (!finished) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        finished = true;
      } else {
        buffer += decoder.decode(value, { stream: true });
      }

      const parsed = consumeSseEvents(buffer, finished);
      buffer = parsed.buffer;

      for (const data of parsed.events) {
        if (data === "[DONE]") {
          finished = true;
          break;
        }

        try {
          const jsonData = JSON.parse(data);
          let chunk = "";
          if (typeof jsonData.response === "string") {
            chunk = jsonData.response;
          } else if (typeof jsonData.choices?.[0]?.delta?.content === "string") {
            chunk = jsonData.choices[0].delta.content;
          }

          if (chunk) {
            responseText += chunk;
            assistantTextEl.textContent = responseText;
            chatMessages.scrollTop = chatMessages.scrollHeight;
          }
        } catch (error) {
          console.warn("Skipping an unreadable streaming event:", error);
        }
      }
    }

    if (responseText) {
      chatHistory.push({ role: "assistant", content: responseText });
      chatHistory = chatHistory.slice(-100);
      saveChatHistory();
    } else {
      assistantTextEl.textContent = "Yanıt alınamadı. Lütfen tekrar dene.";
    }
  } catch (error) {
    console.error("RIHO AI chat error:", error);
    assistantTextEl.textContent =
      error instanceof Error && error.message.startsWith("RIHO AI sunucu hatası")
        ? error.message
        : "Bağlantı kurulamadı. İnternet bağlantını kontrol edip tekrar dene.";
  } finally {
    typingIndicator.classList.remove("visible");
    isProcessing = false;
    userInput.disabled = false;
    sendButton.disabled = false;
    userInput.focus();
  }
}

function normalizeAssistantMarkdown(content) {
  return String(content || "")
    .replace(/\\([\\*_{}\[\]()#+.!>-])/g, "$1")
    .replace(/&#91;/gi, "[")
    .replace(/&#93;/gi, "]")
    .replace(/&ast;/gi, "*")
    .replace(/&amp;/gi, "&");
}

function appendInlineAssistantMarkdown(parent, text) {
  const pattern = /\*\*([^*]+)\*\*|\*([^*]+)\*|\x60([^\x60]+)\x60|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let cursor = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) parent.appendChild(document.createTextNode(text.slice(cursor, match.index)));
    let node;
    if (match[1] !== undefined) {
      node = document.createElement("strong");
      node.textContent = match[1];
    } else if (match[2] !== undefined) {
      node = document.createElement("em");
      node.textContent = match[2];
    } else if (match[3] !== undefined) {
      node = document.createElement("code");
      node.textContent = match[3];
    } else {
      node = document.createElement("a");
      node.textContent = match[4];
      try {
        const url = new URL(match[5]);
        if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Unsupported link");
        node.href = url.toString();
        node.target = "_blank";
        node.rel = "noopener noreferrer";
      } catch {
        node = document.createTextNode(match[0]);
      }
    }
    parent.appendChild(node);
    cursor = pattern.lastIndex;
  }
  if (cursor < text.length) parent.appendChild(document.createTextNode(text.slice(cursor)));
}

function renderAssistantMarkdown(container, content) {
  const lines = normalizeAssistantMarkdown(content).split(/\r?\n/);
  let activeList = null;
  let activeListType = "";
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      activeList = null;
      activeListType = "";
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      const type = bullet ? "ul" : "ol";
      if (!activeList || activeListType !== type) {
        activeList = document.createElement(type);
        container.appendChild(activeList);
        activeListType = type;
      }
      const item = document.createElement("li");
      appendInlineAssistantMarkdown(item, (bullet || numbered)[1]);
      activeList.appendChild(item);
      continue;
    }
    activeList = null;
    activeListType = "";
    const block = document.createElement(heading ? "h3" : "p");
    appendInlineAssistantMarkdown(block, heading ? heading[2] : line);
    container.appendChild(block);
  }
}

function addMessageToChat(role, content) {
  const messageEl = document.createElement("div");
  messageEl.className = "message " + role + "-message";
  if (role === "assistant") {
    renderAssistantMarkdown(messageEl, content);
  } else {
    const paragraph = document.createElement("p");
    paragraph.textContent = content;
    messageEl.appendChild(paragraph);
  }
  chatMessages.appendChild(messageEl);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function consumeSseEvents(buffer, flush = false) {
  const normalized = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split("\n\n");
  const remainder = flush ? "" : blocks.pop();
  const events = [];

  for (const block of blocks) {
    const dataLines = block
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""));
    if (dataLines.length) events.push(dataLines.join("\n"));
  }

  if (flush && blocks.length === 0 && normalized.trim()) {
    const dataLines = normalized
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""));
    if (dataLines.length) events.push(dataLines.join("\n"));
  }

  return { events, buffer: remainder };
}
