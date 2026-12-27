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
