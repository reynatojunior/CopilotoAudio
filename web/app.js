"use strict";

const byId = (id) => document.getElementById(id);
const fileMode = byId("file-mode");
const micMode = byId("mic-mode");
const filePanel = byId("file-panel");
const micPanel = byId("mic-panel");
const fileInput = byId("file-input");
const chooseFile = byId("choose-file");
const recordButton = byId("record-button");
const micLabel = byId("mic-label");
const clock = byId("record-clock");
const audioPlayer = byId("audio-player");
const transcribe = byId("transcribe");
const language = byId("language");
const transcript = byId("transcript");
const resultLanguage = byId("result-language");
const copy = byId("copy");
const download = byId("download");
const status = byId("status");
const error = byId("error");
const resultStatus = byId("result-status");
const mib = 1024 * 1024;
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const languageNames = new Intl.DisplayNames(["pt-BR"], { type: "language" });
const supportedExtensions = /\.(aac|flac|m4a|mp3|mp4|oga|ogg|opus|wav|webm)$/i;
const recordingTypes = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

let config;
let mode = "file";
let audio;
let audioUrl;
let recording;
let recorderPhase = "idle";
let processing = false;

function render() {
  const recorderBusy = recorderPhase !== "idle";
  const locked = recorderBusy || processing;
  fileMode.disabled = locked;
  micMode.disabled = locked;
  chooseFile.disabled = locked || !config;
  recordButton.disabled = processing || !config || ["requesting", "stopping"].includes(recorderPhase);
  language.disabled = locked;
  transcribe.disabled = locked || !audio;
  copy.disabled = !transcript.value.trim();
  download.disabled = copy.disabled;
  micPanel.classList.toggle("recording", recorderPhase === "recording");
  micLabel.textContent = recorderPhase === "recording" ? "Gravação em andamento" : "Grave pelo microfone";
  recordButton.textContent = {
    idle: "Iniciar gravação",
    requesting: "Aguardando permissão…",
    recording: "Parar gravação",
    stopping: "Concluindo gravação…",
  }[recorderPhase];
  transcript.readOnly = !resultLanguage.textContent;
}

function showError(message = "") {
  error.textContent = message;
  error.hidden = !message;
}

function setAudio(file) {
  audio = file;
  audioPlayer.pause();
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = file ? URL.createObjectURL(file) : "";
  if (audioUrl) {
    audioPlayer.src = audioUrl;
    byId("audio-name").textContent = file.name;
    byId("audio-name").title = file.name;
    byId("audio-size").textContent = file.size < mib
      ? `${number.format(file.size / 1024)} KB`
      : `${number.format(file.size / mib)} MB`;
  } else {
    audioPlayer.removeAttribute("src");
    audioPlayer.load();
  }
  byId("selected").hidden = !file;
  transcript.value = "";
  resultLanguage.textContent = "";
  resultStatus.textContent = "";
  status.textContent = "";
  render();
}

function selectFile(file) {
  if (!file || !config || mode !== "file" || processing) return;
  if (!file.type.startsWith("audio/") && !supportedExtensions.test(file.name)) {
    showError("Escolha um arquivo de áudio compatível.");
    return;
  }
  if (!file.size || file.size > config.maxBytes) {
    showError(file.size ? `O áudio pode ter até ${config.maxBytes / mib} MB.` : "O arquivo está vazio.");
    return;
  }
  showError();
  setAudio(file);
}

function switchMode(nextMode) {
  if (mode === nextMode) return;
  mode = nextMode;
  fileMode.setAttribute("aria-pressed", mode === "file");
  micMode.setAttribute("aria-pressed", mode === "mic");
  filePanel.hidden = mode !== "file";
  micPanel.hidden = mode !== "mic";
  clock.textContent = "00:00";
  showError();
  setAudio(null);
}

function stopRecording() {
  if (recording?.recorder.state !== "recording") return;
  recorderPhase = "stopping";
  recording.recorder.stop();
  render();
}

async function startRecording() {
  showError();
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showError("O microfone está indisponível. Abra o endereço local ou use HTTPS em um navegador compatível.");
    return;
  }
  recorderPhase = "requesting";
  render();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = recordingTypes.find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks = [];
    let bytes = 0;
    let failed = false;
    const start = performance.now();
    let timer;

    recorder.addEventListener("dataavailable", ({ data }) => {
      if (!data.size || failed) return;
      bytes += data.size;
      if (bytes > config.maxBytes) {
        failed = true;
        showError(`A gravação ultrapassou ${config.maxBytes / mib} MB. Tente uma gravação mais curta.`);
        stopRecording();
        return;
      }
      chunks.push(data);
    });
    recorder.addEventListener("error", () => {
      failed = true;
      showError("A gravação foi interrompida. Confira o microfone e tente novamente.");
    });
    recorder.addEventListener("stop", () => {
      clearInterval(timer);
      stream.getTracks().forEach((track) => track.stop());
      recording = null;
      recorderPhase = "idle";
      if (failed || !bytes) {
        if (!failed) showError("Nenhum áudio foi gravado. Tente novamente.");
        render();
        return;
      }
      const type = recorder.mimeType || chunks[0].type;
      const extension = { "audio/mp4": "m4a", "audio/ogg": "ogg" }[type.split(";")[0]] || "webm";
      setAudio(new File(chunks, `gravação.${extension}`, { type }));
      status.textContent = "Gravação pronta para transcrever.";
    });

    recorder.start(250);
    recording = { recorder, stream };
    recorderPhase = "recording";
    setAudio(null);
    clock.textContent = "00:00";
    timer = setInterval(() => {
      const seconds = Math.floor((performance.now() - start) / 1000);
      const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
      const remaining = String(seconds % 60).padStart(2, "0");
      clock.textContent = `${minutes}:${remaining}`;
      if (seconds >= config.maxMinutos * 60 - 1) stopRecording();
    }, 250);
  } catch (failure) {
    stream?.getTracks().forEach((track) => track.stop());
    const permissionDenied = ["NotAllowedError", "SecurityError"].includes(failure.name);
    showError(permissionDenied
      ? "Permita o acesso ao microfone nas configurações do navegador e tente novamente."
      : "Não foi possível acessar o microfone. Confira se ele está conectado e disponível.");
    recorderPhase = "idle";
    render();
  }
}

async function runTranscription() {
  if (!audio || processing) return;
  showError();
  resultStatus.textContent = "";
  processing = true;
  status.textContent = "Transcrevendo… Na primeira vez, o modelo pode precisar ser baixado.";
  render();
  try {
    const response = await fetch(`/api/transcrever?idioma=${encodeURIComponent(language.value)}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: audio,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || "A transcrição falhou. Tente novamente.");
    transcript.value = result.texto;
    resultLanguage.textContent = languageNames.of(result.idioma) || result.idioma;
    status.textContent = "Transcrição concluída.";
  } catch (failure) {
    status.textContent = "";
    showError(failure instanceof TypeError || failure instanceof SyntaxError
      ? "A conexão com o servidor local falhou. Confira se o Copiloto Áudio está aberto."
      : failure.message);
  } finally {
    processing = false;
    render();
  }
}

fileMode.addEventListener("click", () => switchMode("file"));
micMode.addEventListener("click", () => switchMode("mic"));
chooseFile.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  selectFile(fileInput.files[0]);
  fileInput.value = "";
});
filePanel.addEventListener("dragover", (event) => {
  event.preventDefault();
  if (!processing) filePanel.classList.add("dragging");
});
filePanel.addEventListener("dragleave", (event) => {
  if (!filePanel.contains(event.relatedTarget)) filePanel.classList.remove("dragging");
});
filePanel.addEventListener("drop", (event) => {
  event.preventDefault();
  filePanel.classList.remove("dragging");
  selectFile(event.dataTransfer.files[0]);
});
recordButton.addEventListener("click", () => {
  if (recorderPhase === "recording") stopRecording();
  else startRecording();
});
transcribe.addEventListener("click", runTranscription);
transcript.addEventListener("input", () => {
  copy.disabled = !transcript.value.trim();
  download.disabled = copy.disabled;
  resultStatus.textContent = "";
});
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(transcript.value);
    resultStatus.textContent = "Texto copiado.";
  } catch {
    transcript.focus();
    transcript.select();
    resultStatus.textContent = "Use o comando de copiar do dispositivo.";
  }
});
download.addEventListener("click", () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([transcript.value], { type: "text/plain;charset=utf-8" }));
  link.download = `${audio.name.replace(/\.[^.]+$/, "")}-transcrição.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
window.addEventListener("pagehide", () => {
  recording?.stream.getTracks().forEach((track) => track.stop());
});

render();
fetch("/api/config")
  .then((response) => {
    if (!response.ok) throw new Error();
    return response.json();
  })
  .then((settings) => {
    config = settings;
    byId("limits").textContent = `Até ${config.maxBytes / mib} MB · ${config.maxMinutos} minutos`;
    render();
  })
  .catch(() => showError("Não foi possível conectar ao servidor local. Recarregue a página."));
