import { getContext, extension_settings } from "../../../extensions.js";
import { saveSettingsDebounced } from "../../../../script.js";

const MODULE_NAME = "manual_chat_panel";

const DEFAULT_SETTINGS = {
    autoOpen: false,
    panelTitle: "Manual LLM Chat",
    systemPrompt: "",
    lastInput: "",
    lastOutput: "",
    panelPosition: {
        top: "100px",
        right: "20px",
        left: "auto",
    },
};

let panel = null;
let isGenerating = false;

function initSettings() {
    if (!extension_settings[MODULE_NAME]) {
        extension_settings[MODULE_NAME] = structuredClone(DEFAULT_SETTINGS);
    } else {
        extension_settings[MODULE_NAME] = {
            ...structuredClone(DEFAULT_SETTINGS),
            ...extension_settings[MODULE_NAME],
            panelPosition: {
                ...DEFAULT_SETTINGS.panelPosition,
                ...(extension_settings[MODULE_NAME].panelPosition || {}),
            },
        };
    }
}

function getSettings() {
    return extension_settings[MODULE_NAME];
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => {
        const map = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
        };
        return map[char] || char;
    });
}

function registerSlashCommands() {
    const stContext = SillyTavern?.getContext?.();
    if (!stContext?.registerSlashCommand) {
        console.warn(`[${MODULE_NAME}] registerSlashCommand not available`);
        return;
    }

    stContext.registerSlashCommand(
        "manual-chat",
        () => {
            togglePanel();
            toastr.info("Toggled manual chat panel", "Manual Chat");
            return "";
        },
        [],
        "Toggle manual chat panel",
        true,
        true
    );
}

function createSettingsUI() {
    if ($("#manual-chat-settings").length) return;

    const settings = getSettings();

    const html = `
        <div id="manual-chat-settings" class="manual-chat-settings">
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b>Manual Chat Panel</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content">
                    <div class="flex-container">
                        <label for="manual-chat-auto-open">Auto-open panel</label>
                        <input type="checkbox" id="manual-chat-auto-open" ${settings.autoOpen ? "checked" : ""}>
                    </div>

                    <div class="flex-container">
                        <label for="manual-chat-title">Panel title</label>
                        <input type="text" id="manual-chat-title" value="${escapeHtml(settings.panelTitle)}">
                    </div>

                    <div class="flex-container manual-chat-settings-block">
                        <label for="manual-chat-system-prompt">Optional system prompt</label>
                        <textarea id="manual-chat-system-prompt" rows="6" placeholder="Optional extra instruction sent with the request...">${escapeHtml(settings.systemPrompt)}</textarea>
                    </div>
                </div>
            </div>
        </div>
    `;

    $("#extensions_settings").append(html);

    $("#manual-chat-auto-open").on("input", function () {
        getSettings().autoOpen = $(this).prop("checked");
        saveSettingsDebounced();
    });

    $("#manual-chat-title").on("change input", function () {
        getSettings().panelTitle = $(this).val() || DEFAULT_SETTINGS.panelTitle;
        updatePanelTitle();
        saveSettingsDebounced();
    });

    $("#manual-chat-system-prompt").on("change", function () {
        getSettings().systemPrompt = $(this).val() || "";
        saveSettingsDebounced();
    });
}

function createPanel() {
    if (panel) return panel;

    const settings = getSettings();

    panel = document.createElement("div");
    panel.id = "manual-chat-panel";
    panel.className = "manual-chat-panel";

    panel.style.top = settings.panelPosition?.top || DEFAULT_SETTINGS.panelPosition.top;
    panel.style.right = settings.panelPosition?.right || DEFAULT_SETTINGS.panelPosition.right;
    panel.style.left = settings.panelPosition?.left || DEFAULT_SETTINGS.panelPosition.left;

    panel.innerHTML = `
        <div class="manual-chat-header">
            <h3 id="manual-chat-panel-title">${escapeHtml(settings.panelTitle)}</h3>
            <div class="manual-chat-actions">
                <button id="manual-chat-clear-output" class="manual-chat-icon-btn" title="Clear output">🧹</button>
                <button id="manual-chat-minimize" class="manual-chat-icon-btn" title="Minimize">−</button>
                <button id="manual-chat-close" class="manual-chat-icon-btn" title="Close">×</button>
            </div>
        </div>

        <div class="manual-chat-body">
            <div class="manual-chat-section">
                <label for="manual-chat-input">Your prompt</label>
                <textarea id="manual-chat-input" class="manual-chat-textarea manual-chat-input" placeholder="Write whatever you want to ask about the current chat...">${escapeHtml(settings.lastInput)}</textarea>
            </div>

            <div class="manual-chat-toolbar">
                <button id="manual-chat-send" class="menu_button">Send to LLM</button>
                <span id="manual-chat-status" class="manual-chat-status">Idle</span>
            </div>

            <div class="manual-chat-section">
                <label for="manual-chat-output">Model response</label>
                <textarea id="manual-chat-output" class="manual-chat-textarea manual-chat-output" readonly placeholder="The reply will appear here...">${escapeHtml(settings.lastOutput)}</textarea>
            </div>
        </div>
    `;

    document.body.appendChild(panel);

    attachPanelEvents();
    makeDraggable(panel, panel.querySelector(".manual-chat-header"));

    return panel;
}

function attachPanelEvents() {
    const inputEl = panel.querySelector("#manual-chat-input");
    const outputEl = panel.querySelector("#manual-chat-output");
    const sendBtn = panel.querySelector("#manual-chat-send");
    const closeBtn = panel.querySelector("#manual-chat-close");
    const minimizeBtn = panel.querySelector("#manual-chat-minimize");
    const clearOutputBtn = panel.querySelector("#manual-chat-clear-output");

    inputEl.addEventListener("input", () => {
        getSettings().lastInput = inputEl.value;
        saveSettingsDebounced();
    });

    sendBtn.addEventListener("click", async () => {
        await generateManualReply();
    });

    closeBtn.addEventListener("click", () => {
        hidePanel();
    });

    minimizeBtn.addEventListener("click", () => {
        panel.classList.toggle("minimized");
        minimizeBtn.textContent = panel.classList.contains("minimized") ? "+" : "−";
    });

    clearOutputBtn.addEventListener("click", () => {
        outputEl.value = "";
        getSettings().lastOutput = "";
        saveSettingsDebounced();
        setStatus("Output cleared");
    });
}

function updatePanelTitle() {
    if (!panel) return;
    const titleEl = panel.querySelector("#manual-chat-panel-title");
    if (titleEl) {
        titleEl.textContent = getSettings().panelTitle || DEFAULT_SETTINGS.panelTitle;
    }
}

function showPanel() {
    createPanel();
    panel.style.display = "flex";
}

function hidePanel() {
    if (!panel) return;
    panel.style.display = "none";
}

function togglePanel() {
    createPanel();
    const isHidden = panel.style.display === "none" || getComputedStyle(panel).display === "none";
    if (isHidden) {
        showPanel();
    } else {
        hidePanel();
    }
}

function setStatus(message) {
    if (!panel) return;
    const el = panel.querySelector("#manual-chat-status");
    if (el) {
        el.textContent = message;
    }
}

function setGeneratingState(active) {
    isGenerating = active;

    if (!panel) return;

    const sendBtn = panel.querySelector("#manual-chat-send");
    const inputEl = panel.querySelector("#manual-chat-input");

    if (sendBtn) {
        sendBtn.disabled = active;
        sendBtn.textContent = active ? "Generating..." : "Send to LLM";
    }

    if (inputEl) {
        inputEl.disabled = active;
    }
}

function getChatHistoryText() {
    const context = getContext();
    const chat = Array.isArray(context?.chat) ? context.chat : [];

    const lines = [];

    for (const msg of chat) {
        if (!msg || typeof msg.mes !== "string") continue;

        const role = msg.is_user ? "User" : (msg.name || "Assistant");
        const text = msg.mes.trim();

        if (!text) continue;
        lines.push(`${role}: ${text}`);
    }

    return lines.join("\n\n");
}

function buildPrompt(userInput) {
    const settings = getSettings();
    const chatHistory = getChatHistoryText();

    return [
        settings.systemPrompt?.trim() ? `System instruction:\n${settings.systemPrompt.trim()}` : "",
        "Current chat history:",
        chatHistory || "[No chat history found]",
        "",
        "User request about that chat:",
        userInput.trim(),
    ]
        .filter(Boolean)
        .join("\n\n");
}

async function generateManualReply() {
    if (isGenerating) return;

    createPanel();

    const inputEl = panel.querySelector("#manual-chat-input");
    const outputEl = panel.querySelector("#manual-chat-output");

    const userInput = inputEl?.value?.trim() || "";
    if (!userInput) {
        toastr.warning("Write something first.", "Manual Chat");
        setStatus("No input");
        return;
    }

    setGeneratingState(true);
    setStatus("Sending full chat history...");
    outputEl.value = "";

    try {
        const context = getContext();
        const fullPrompt = buildPrompt(userInput);

        let result = "";

        if (typeof context.generateRaw === "function") {
            result = await context.generateRaw({
                prompt: fullPrompt,
                systemPrompt: "You answer the user's manual question about the current chat. Use the provided chat history as context.",
            });
        } else if (typeof context.generateQuietPrompt === "function") {
            result = await context.generateQuietPrompt({
                quietPrompt: fullPrompt,
            });
        } else {
            throw new Error("Neither generateRaw nor generateQuietPrompt is available.");
        }

        const finalText = String(result || "").trim() || "[No response returned]";

        outputEl.value = finalText;
        outputEl.scrollTop = 0;

        getSettings().lastInput = userInput;
        getSettings().lastOutput = finalText;
        saveSettingsDebounced();

        setStatus("Done");
    } catch (error) {
        console.error(`[${MODULE_NAME}] Generation failed`, error);
        const errorText = `Generation failed:\n${error?.message || error}`;
        outputEl.value = errorText;
        getSettings().lastOutput = errorText;
        saveSettingsDebounced();
        setStatus("Error");
        toastr.error(error?.message || "Unknown error", "Manual Chat");
    } finally {
        setGeneratingState(false);
    }
}

function makeDraggable(element, handle) {
    let pos1 = 0;
    let pos2 = 0;
    let pos3 = 0;
    let pos4 = 0;

    if (!handle) return;

    handle.onmousedown = dragMouseDown;

    function dragMouseDown(event) {
        event.preventDefault();
        pos3 = event.clientX;
        pos4 = event.clientY;
        document.onmouseup = closeDragElement;
        document.onmousemove = elementDrag;
    }

    function elementDrag(event) {
        event.preventDefault();

        pos1 = pos3 - event.clientX;
        pos2 = pos4 - event.clientY;
        pos3 = event.clientX;
        pos4 = event.clientY;

        element.style.top = `${element.offsetTop - pos2}px`;
        element.style.left = `${element.offsetLeft - pos1}px`;
        element.style.right = "auto";

        getSettings().panelPosition = {
            top: element.style.top,
            left: element.style.left,
            right: "auto",
        };
    }

    function closeDragElement() {
        document.onmouseup = null;
        document.onmousemove = null;
        saveSettingsDebounced();
    }
}

function setupEventListeners() {
    const context = getContext();
    const { eventSource, event_types } = context || {};

    if (!eventSource || !event_types) return;

    eventSource.on(event_types.APP_READY, () => {
        if (getSettings().autoOpen) {
            setTimeout(() => showPanel(), 800);
        }
    });
}

async function initializeExtension() {
    initSettings();
    createSettingsUI();
    registerSlashCommands();
    setupEventListeners();
    createPanel();

    if (getSettings().autoOpen) {
        showPanel();
    } else {
        hidePanel();
    }

    console.log(`[${MODULE_NAME}] Extension loaded`);
}

$(async () => {
    try {
        await initializeExtension();
    } catch (error) {
        console.error(`[${MODULE_NAME}] Initialization failed`, error);
    }
});
