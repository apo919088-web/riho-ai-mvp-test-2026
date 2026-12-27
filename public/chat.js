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

const STORAGE_KEY = "riho-ai-chat-history-v1";
const DEFAULT_HISTORY = [
  {
    role: "assistant",
    content: "Merhaba! Ben RIHO AI. Sana nasıl yardımcı olabilirim?",
  },
];

let chatHistory = loadChatHistory();
let isProcessing = false;

function loadChatHistory() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return [...DEFAULT_HISTORY];
    const parsed = JSON.parse(saved);
    if (
      !Array.isArray(parsed) ||
      !parsed.every(
        (item) =>
          item &&
          ["user", "assistant"].includes(item.role) &&
          typeof item.content === "string",
      )
    ) {
      return [...DEFAULT_HISTORY];
    }
    return parsed.length ? parsed.slice(-100) : [...DEFAULT_HISTORY];
  } catch (error) {
    console.warn("Could not load saved chat history:", error);
    return [...DEFAULT_HISTORY];
  }
}

function saveChatHistory() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chatHistory.slice(-100)));
  } catch (error) {
    console.warn("Could not save chat history:", error);
  }
}

function renderChatHistory() {
  chatMessages.replaceChildren();
  for (const message of chatHistory) {
    addMessageToChat(message.role, message.content);
  }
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

renderChatHistory();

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
      body: JSON.stringify({ query, messages: buildRequestMessages(researchMessages, 46_000) }),
    });
    const data = await response.json();

    if (!response.ok) {
      const providerStatus = Number.isInteger(data.provider_status) ? " (Tavily HTTP " + data.provider_status + ")" : "";
      const message = data.research_status === "not_configured"
        ? "Web araştırması henüz etkinleştirilmedi. Tavily anahtarı sunucuya güvenli biçimde eklenmiş olsa da araştırma kodu henüz canlı sürüme alınmadı."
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
      sourceDate.textContent = source.published_date
        ? "Yayınlanma / güncellenme tarihi (Tavily tahmini): " + source.published_date
        : "Yayınlanma tarihi tespit edilemedi.";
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

    const download = await fetch("/api/pdf?url=" + encodeURIComponent(source.url));
    if (!download.ok) {
      let detail = "PDF indirilemedi (HTTP " + download.status + ").";
      try {
        const errorData = await download.json();
        if (errorData.error) detail = errorData.error;
      } catch {}
      throw new Error(detail);
    }

    const bytes = await download.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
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
      body: JSON.stringify({ messages: buildRequestMessages(chatHistory) }),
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

function addMessageToChat(role, content) {
  const messageEl = document.createElement("div");
  messageEl.className = "message " + role + "-message";
  const paragraph = document.createElement("p");
  paragraph.textContent = content;
  messageEl.appendChild(paragraph);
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
