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

  for (let index = messages.length - 1; index >= 0 && selected.length < 40; index--) {
    const message = messages[index];
    const entryBytes = new TextEncoder().encode(JSON.stringify(message)).byteLength + 1;
    if (usedBytes + entryBytes > maxBytes) break;
    selected.unshift(message);
    usedBytes += entryBytes;
  }

  return selected;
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

    const response = await fetch("/api/research", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, messages: buildRequestMessages(researchMessages, 46_000), ...getAssistantRequestOptions() }),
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
    addMessageToChat("assistant", answer);

    const wrapper = document.createElement("div");
    wrapper.className = "message assistant-message";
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
        authority_candidates_only: "Yetkili kurum adayı korundu; konu kanıtı olarak henüz doğrulanmadı",
        no_results: "Sonuç bulunamadı",
        results_not_selected: "Konuyla eşleşen aday bulundu ancak son listeye alınmadı",
        no_eligible_sources: data.official_only
          ? "Sonuç bulundu ancak konu ve resmî alan adı filtresine uyan aday yok"
          : "Sonuçlar istenen teknoloji ve kanıt kapsamıyla eşleşmedi",
        search_failed: "Arama başarısız",
      };
      for (const [index, coverage] of data.search_coverage.entries()) {
        const item = document.createElement("li");
        const status = coverageLabels[coverage.status] || "Durum bilinmiyor";
        item.textContent = (index + 1) + ". " + coverage.query + " — " + status +
          " (" + Number(coverage.results_found || 0) + " sonuç, " +
          Number(coverage.government_domain_results || 0) + " kamu alan adı, " +
          Number(coverage.authority_domain_candidates || 0) + " yetkili kurum alan adı adayı, " +
          Number(coverage.topic_relevant_candidates ?? coverage.eligible_sources_found ?? 0) + " konuyla eşleşen aday, " +
          Number(coverage.authority_discovery_candidates_selected || 0) + " yalnızca kurum adayı, " +
          Number(coverage.selected_sources || 0) + " seçilen kaynak)";
        coverageList.appendChild(item);
      }
      wrapper.appendChild(coverageList);

      const evidenceHeading = document.createElement("p");
      evidenceHeading.textContent = "Arama konusu ve seçilen kaynak eşleşmesi (bu tablo tek başına kanıt doğrulaması değildir):";
      wrapper.appendChild(evidenceHeading);

      const evidenceTable = document.createElement("table");
      evidenceTable.className = "research-coverage-table";
      const evidenceHead = document.createElement("thead");
      const evidenceHeadRow = document.createElement("tr");
      for (const label of ["Arama konusu", "Durum", "Seçilen kaynaklar", "Kontrol notu"]) {
        const cell = document.createElement("th");
        cell.textContent = label;
        evidenceHeadRow.appendChild(cell);
      }
      evidenceHead.appendChild(evidenceHeadRow);
      evidenceTable.appendChild(evidenceHead);

      const evidenceBody = document.createElement("tbody");
      const selectedSources = Array.isArray(data.sources) ? data.sources : [];
      for (const [queryIndex, coverage] of data.search_coverage.entries()) {
        const row = document.createElement("tr");
        const related = selectedSources
          .map((source, sourceIndex) => ({ source, sourceIndex }))
          .filter(({ source }) => Array.isArray(source.query_indexes) && source.query_indexes.includes(queryIndex));
        const authoritySources = related.filter(({ source }) => Array.isArray(source.authority_query_indexes) && source.authority_query_indexes.includes(queryIndex));
        const publicSources = related.filter(({ source }) => source.source_type === "government_domain");

        const queryCell = document.createElement("td");
        queryCell.textContent = coverage.query || "Arama konusu belirtilmedi";
        row.appendChild(queryCell);

        const statusCell = document.createElement("td");
        statusCell.textContent = coverageLabels[coverage.status] || "Durum bilinmiyor";
        row.appendChild(statusCell);

        const sourcesCell = document.createElement("td");
        sourcesCell.textContent = related.length
          ? related.map(({ source, sourceIndex }) => "[" + (sourceIndex + 1) + "] " + (source.title || source.url)).join(" · ")
          : "Seçilen kaynak yok";
        row.appendChild(sourcesCell);

        const noteCell = document.createElement("td");
        noteCell.textContent = authoritySources.length
          ? "Yetkili kurum alan adı adayı var; çağrı/karar metni ve proje uygunluğu ayrıca doğrulanmalı."
          : publicSources.length
            ? "Kamu alan adı var; kurum yetkisi ve belgenin kapsamı ayrıca doğrulanmalı."
            : "Seçilen resmî kurum alan adı adayı yok; bu konu için doğrulanmış bulgu sunulmamalı.";
        row.appendChild(noteCell);
        evidenceBody.appendChild(row);
      }
      evidenceTable.appendChild(evidenceBody);
      wrapper.appendChild(evidenceTable);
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

      if (isPdfSource(source)) {
        const readButton = document.createElement("button");
        readButton.type = "button";
        readButton.className = "pdf-read-button";
        readButton.textContent = "PDF'yi oku ve sayfa numaralarıyla yanıtla";
        readButton.addEventListener("click", () => readPdfSource(source, query, readButton));
        item.appendChild(readButton);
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
      sourceDate.textContent = (source.authority_match === true
        ? "Yetkili kurum alan adı adayı · belge kapsamı ve hukuki yetki ayrıca doğrulanmalı · "
        : source.source_type === "government_domain"
          ? "Kamu alan adı · yetkili birincil kaynak olduğu ayrıca doğrulanmalı · "
          : "İkincil kaynak · ") + (source.published_date
        ? "Yayınlanma / güncellenme tarihi (Tavily tespiti): " + source.published_date
        : "Yayınlanma tarihi tespit edilemedi.");
      const evidenceStageLabels = {
        yekdem_final_list: "EPDK · 2027 Nihai YEK Listesi",
        yekdem_application_notice: "EPDK · YEKDEM başvuru duyurusu",
        yekdem_tariff_evidence: "YEKDEM · tarife/fiyat kanıtı; kapsam ayrıca kontrol edilmeli",
        yeka_competition_results: "YEKA · yarışma sonucu",
        yeka_competition_schedule: "YEKA · yarışma takvimi/duyurusu",
        yeka_competition_notice_or_documents: "YEKA · şartname/yarışma belgesi; sonuç değildir",
        ipard_13th_call_notice: "IPARD III · 13. çağrı duyurusu",
        ipard_application_guide: "IPARD III · başvuru rehberi",
      };
      if (evidenceStageLabels[source.evidence_stage]) {
        sourceDate.textContent += " Kanıt türü: " + evidenceStageLabels[source.evidence_stage] + ".";
      }
      if (source.extraction_status === "extracted") {
        sourceDate.textContent += " Resmî sayfa metni doğrudan çıkarıldı; hukukî geçerlilik ayrıca kontrol edilmelidir.";
      } else if (source.extraction_status === "failed") {
        sourceDate.textContent += " Tam metin çıkarılamadı; arama özeti tek başına kanıt değildir.";
      } else if (source.extraction_status === "pdf_page_reader_required") {
        sourceDate.textContent += " PDF, sayfa numaralı okuyucuyla ayrıca incelenmelidir.";
      }
      item.appendChild(sourceDate);
      if (source.extracted_content) {
        const extracted = document.createElement("p");
        extracted.className = "source-extract";
        extracted.textContent = "Resmî sayfadan çıkarılan metin (ilk bölüm): " + source.extracted_content.slice(0, 1200);
        item.appendChild(extracted);
      }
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

async function readPdfSource(source, query, button) {
  if (isProcessing) return;
  if (!window.pdfjsLib) {
    addMessageToChat("assistant", "PDF okuyucu yüklenemedi. İnternet bağlantını kontrol edip sayfayı yenile.");
    return;
  }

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

    // Give PDF.js the same-origin proxy URL. It can then request byte ranges
    // instead of downloading the entire PDF into browser memory at once.
    const pdfUrl = "/api/pdf?url=" + encodeURIComponent(source.url);
    const pdf = await window.pdfjsLib.getDocument({
      url: pdfUrl,
      disableStream: true,
      disableAutoFetch: true,
      rangeChunkSize: 256 * 1024,
    }).promise;
    const pages = [];
    let totalChars = 0;
    const maxPages = Math.min(pdf.numPages, 40);

    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => item && typeof item.str === "string" ? item.str : "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (pageText) {
        const remaining = 36_000 - totalChars;
        if (remaining <= 0) break;
        const clipped = pageText.slice(0, Math.min(4000, remaining));
        pages.push({ pageNumber, text: clipped });
        totalChars += clipped.length;
      }
      if (totalChars >= 36_000) break;
      button.textContent = "PDF okunuyor… " + pageNumber + "/" + maxPages;
    }

    if (!pages.length) {
      throw new Error("PDF'de seçilebilir metin bulunamadı. Belge taranmış görüntülerden oluşuyor olabilir; OCR henüz desteklenmiyor.");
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
      }),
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

    const note = result.document?.partial
      ? "Not: Belgenin " + result.document.pages_read.length + " / " + result.document.total_pages + " PDF sayfası incelendi. Yanıt yalnızca okunan sayfalara dayanır."
      : "Not: " + result.document?.pages_read.length + " PDF sayfası incelendi. " + (result.message || "");
    addMessageToChat("assistant", note);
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
}

async function sendMessage() {
  const message = userInput.value.trim();
  if (!message || isProcessing) return;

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
