const speechSupported = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

const elements = {
  supportStatus: document.querySelector("#supportStatus"),
  textInput: document.querySelector("#textInput"),
  textStats: document.querySelector("#textStats"),
  voiceSelect: document.querySelector("#voiceSelect"),
  rateRange: document.querySelector("#rateRange"),
  pitchRange: document.querySelector("#pitchRange"),
  volumeRange: document.querySelector("#volumeRange"),
  rateValue: document.querySelector("#rateValue"),
  pitchValue: document.querySelector("#pitchValue"),
  volumeValue: document.querySelector("#volumeValue"),
  speakButton: document.querySelector("#speakButton"),
  pauseButton: document.querySelector("#pauseButton"),
  stopButton: document.querySelector("#stopButton"),
  sampleButton: document.querySelector("#sampleButton"),
  clearButton: document.querySelector("#clearButton"),
  readStatus: document.querySelector("#readStatus"),
  progressBar: document.querySelector("#progressBar"),
  currentText: document.querySelector("#currentText"),
};

let voices = [];
let chunks = [];
let currentChunkIndex = 0;
let isSpeaking = false;
let isPaused = false;

const sampleText =
  "こんにちは。これはブラウザ標準機能だけで動く読み上げアプリです。声、速度、高さ、音量を調整できます。長い文章も句読点ごとに区切って、順番に読み上げます。";

function setSupportStatus() {
  if (speechSupported) {
    elements.supportStatus.textContent = "利用可能";
    elements.supportStatus.classList.add("ready");
    return;
  }

  elements.supportStatus.textContent = "非対応";
  elements.supportStatus.classList.add("error");
  elements.readStatus.textContent = "このブラウザでは読み上げを使えません";
  elements.speakButton.disabled = true;
  elements.pauseButton.disabled = true;
  elements.stopButton.disabled = true;
  elements.voiceSelect.disabled = true;
}

function populateVoices() {
  if (!speechSupported) return;

  voices = window.speechSynthesis.getVoices();
  elements.voiceSelect.innerHTML = "";

  if (!voices.length) {
    const option = document.createElement("option");
    option.textContent = "声を読み込み中";
    option.value = "";
    elements.voiceSelect.append(option);
    return;
  }

  const sortedVoices = [...voices].sort((a, b) => {
    const aJapanese = a.lang.toLowerCase().startsWith("ja") ? 0 : 1;
    const bJapanese = b.lang.toLowerCase().startsWith("ja") ? 0 : 1;
    return aJapanese - bJapanese || a.name.localeCompare(b.name, "ja");
  });

  sortedVoices.forEach((voice) => {
    const option = document.createElement("option");
    option.value = voice.name;
    option.textContent = `${voice.name} (${voice.lang})`;
    option.dataset.lang = voice.lang;
    elements.voiceSelect.append(option);
  });

  const preferredVoice =
    sortedVoices.find((voice) => voice.lang === "ja-JP") ??
    sortedVoices.find((voice) => voice.lang.toLowerCase().startsWith("ja")) ??
    sortedVoices[0];

  if (preferredVoice) {
    elements.voiceSelect.value = preferredVoice.name;
  }
}

function getSelectedVoice() {
  return voices.find((voice) => voice.name === elements.voiceSelect.value) ?? null;
}

function normalizeText(text) {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function segmentSentences(text) {
  if ("Segmenter" in Intl) {
    try {
      const segmenter = new Intl.Segmenter("ja", { granularity: "sentence" });
      return [...segmenter.segment(text)].map((item) => item.segment.trim()).filter(Boolean);
    } catch {
      // Older browsers can expose Intl.Segmenter without sentence segmentation.
    }
  }

  return text.match(/[^。．.!！？?\n]+[。．.!！？?]?|\n+/gu)?.map((item) => item.trim()).filter(Boolean) ?? [];
}

function splitIntoChunks(text) {
  const normalized = normalizeText(text);
  if (!normalized) return [];

  const result = [];
  const maxLength = 180;

  segmentSentences(normalized).forEach((sentence) => {
    if (sentence.length <= maxLength) {
      result.push(sentence);
      return;
    }

    for (let index = 0; index < sentence.length; index += maxLength) {
      result.push(sentence.slice(index, index + maxLength));
    }
  });

  return result;
}

function updateStats() {
  const count = elements.textInput.value.trim().length;
  const minutes = count ? Math.max(1, Math.round(count / 360)) : 0;
  elements.textStats.textContent = count ? `${count}文字 / 約${minutes}分` : "0文字";
}

function updateRangeOutputs() {
  elements.rateValue.value = Number(elements.rateRange.value).toFixed(1);
  elements.pitchValue.value = Number(elements.pitchRange.value).toFixed(1);
  elements.volumeValue.value = Number(elements.volumeRange.value).toFixed(1);
}

function updateControls() {
  elements.speakButton.disabled = !speechSupported || isSpeaking || !elements.textInput.value.trim();
  elements.pauseButton.disabled = !speechSupported || !isSpeaking;
  elements.stopButton.disabled = !speechSupported || !isSpeaking;
  elements.pauseButton.querySelector("span:last-child").textContent = isPaused ? "再開" : "一時停止";
  elements.pauseButton.querySelector("span:first-child").textContent = isPaused ? "▶" : "Ⅱ";
}

function updateProgress() {
  if (!chunks.length) {
    elements.progressBar.value = 0;
    return;
  }

  elements.progressBar.value = (currentChunkIndex + 1) / chunks.length;
}

function finishReading(message = "読み上げ完了") {
  isSpeaking = false;
  isPaused = false;
  currentChunkIndex = 0;
  chunks = [];
  elements.readStatus.textContent = message;
  elements.currentText.textContent = "";
  elements.progressBar.value = message === "読み上げ完了" ? 1 : 0;
  updateControls();
}

function createUtterance(text) {
  const utterance = new SpeechSynthesisUtterance(text);
  const selectedVoice = getSelectedVoice();

  utterance.lang = selectedVoice?.lang ?? "ja-JP";
  utterance.voice = selectedVoice;
  utterance.rate = Number(elements.rateRange.value);
  utterance.pitch = Number(elements.pitchRange.value);
  utterance.volume = Number(elements.volumeRange.value);

  utterance.onstart = () => {
    elements.readStatus.textContent = `${currentChunkIndex + 1} / ${chunks.length}`;
    elements.currentText.textContent = text;
    updateProgress();
  };

  utterance.onend = () => {
    if (!isSpeaking) return;

    currentChunkIndex += 1;
    if (currentChunkIndex >= chunks.length) {
      finishReading();
      return;
    }

    speakCurrentChunk();
  };

  utterance.onerror = () => {
    if (!isSpeaking) return;
    finishReading("読み上げを中断しました");
  };

  return utterance;
}

function speakCurrentChunk() {
  const text = chunks[currentChunkIndex];
  if (!text) {
    finishReading();
    return;
  }

  window.speechSynthesis.speak(createUtterance(text));
}

function startReading() {
  chunks = splitIntoChunks(elements.textInput.value);
  if (!chunks.length || !speechSupported) return;

  window.speechSynthesis.cancel();
  currentChunkIndex = 0;
  isSpeaking = true;
  isPaused = false;
  updateControls();
  updateProgress();
  speakCurrentChunk();
}

function togglePause() {
  if (!speechSupported || !isSpeaking) return;

  if (isPaused) {
    window.speechSynthesis.resume();
    isPaused = false;
  } else {
    window.speechSynthesis.pause();
    isPaused = true;
  }

  updateControls();
}

function stopReading() {
  if (!speechSupported) return;

  isSpeaking = false;
  isPaused = false;
  window.speechSynthesis.cancel();
  finishReading("停止しました");
}

function clearText() {
  stopReading();
  elements.textInput.value = "";
  elements.textInput.focus();
  updateStats();
  updateControls();
}

function loadSample() {
  stopReading();
  elements.textInput.value = sampleText;
  updateStats();
  updateControls();
}

setSupportStatus();
populateVoices();
updateRangeOutputs();
updateStats();
updateControls();

if (speechSupported) {
  window.speechSynthesis.addEventListener("voiceschanged", populateVoices);
  window.setTimeout(populateVoices, 500);
}

elements.textInput.addEventListener("input", () => {
  updateStats();
  updateControls();
});

elements.rateRange.addEventListener("input", updateRangeOutputs);
elements.pitchRange.addEventListener("input", updateRangeOutputs);
elements.volumeRange.addEventListener("input", updateRangeOutputs);
elements.speakButton.addEventListener("click", startReading);
elements.pauseButton.addEventListener("click", togglePause);
elements.stopButton.addEventListener("click", stopReading);
elements.clearButton.addEventListener("click", clearText);
elements.sampleButton.addEventListener("click", loadSample);

window.addEventListener("beforeunload", () => {
  if (speechSupported) {
    window.speechSynthesis.cancel();
  }
});
