import argparse
import logging
import os
from functools import cache
from io import BytesIO
from pathlib import Path
from threading import Lock

import av
import numpy as np
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.staticfiles import StaticFiles
from faster_whisper import WhisperModel
from huggingface_hub.errors import LocalEntryNotFoundError
from starlette.middleware.trustedhost import TrustedHostMiddleware


ROOT = Path(__file__).resolve().parent
MODEL_NAME = os.environ.get("COPILOTO_AUDIO_MODELO", "small")
MAX_BYTES = 50 * 1024 * 1024
MAX_MINUTES = 30
SAMPLE_RATE = 16_000
logger = logging.getLogger(__name__)
inference_lock = Lock()

app = FastAPI(title="Copiloto Áudio")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@cache
def load_model() -> WhisperModel:
    options = {
        "device": "cpu",
        "compute_type": "int8",
        "download_root": str(ROOT / ".runtime" / "models"),
        "use_auth_token": False,
    }
    try:
        return WhisperModel(MODEL_NAME, local_files_only=True, **options)
    except LocalEntryNotFoundError:
        return WhisperModel(MODEL_NAME, **options)


def decode_audio(content: bytearray) -> np.ndarray:
    pcm = bytearray()
    max_pcm_bytes = MAX_MINUTES * 60 * SAMPLE_RATE * 2
    resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)

    try:
        with av.open(BytesIO(content), mode="r") as container:
            if not container.streams.audio:
                raise HTTPException(422, "O arquivo não contém uma faixa de áudio.")

            def append_frames(frames: list[av.AudioFrame]) -> None:
                for frame in frames:
                    if len(pcm) + frame.samples * 2 > max_pcm_bytes:
                        raise HTTPException(413, f"O áudio pode ter até {MAX_MINUTES} minutos.")
                    pcm.extend(frame.to_ndarray().tobytes())

            for frame in container.decode(audio=0):
                append_frames(resampler.resample(frame))
            append_frames(resampler.resample(None))
    except (av.FFmpegError, ValueError) as error:
        raise HTTPException(422, "Não foi possível ler o áudio. Confira o formato do arquivo.") from error

    if not pcm:
        raise HTTPException(422, "O áudio está vazio.")
    return np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0


def transcribe_audio(content: bytearray, language: str) -> dict[str, str]:
    audio = decode_audio(content)
    try:
        segments, info = load_model().transcribe(
            audio,
            language=None if language == "auto" else language,
            task="transcribe",
            vad_filter=True,
        )
        text = " ".join(segment.text.strip() for segment in segments).strip()
    except Exception as error:
        logger.exception("Falha ao executar o Faster Whisper")
        raise HTTPException(
            503, "O modelo está indisponível. Confira a conexão para o primeiro download e tente novamente."
        ) from error

    if not text:
        raise HTTPException(422, "Nenhuma fala foi reconhecida. Confira o volume do áudio.")
    return {"texto": text, "idioma": info.language}


@app.get("/api/config")
def get_config() -> dict[str, int]:
    return {"maxBytes": MAX_BYTES, "maxMinutos": MAX_MINUTES}


@app.post("/api/transcrever")
async def transcrever(request: Request, idioma: str = "pt") -> dict[str, str]:
    if idioma not in {"pt", "auto"}:
        raise HTTPException(400, "Selecione português ou a detecção automática.")
    if request.headers.get("content-type") != "application/octet-stream":
        raise HTTPException(415, "Envie o conteúdo binário do áudio.")
    if int(request.headers.get("content-length", "0")) > MAX_BYTES:
        raise HTTPException(413, "O áudio pode ter até 50 MB.")
    if not inference_lock.acquire(blocking=False):
        raise HTTPException(429, "Já há uma transcrição em andamento. Tente novamente ao terminar.")

    try:
        content = bytearray()
        async for chunk in request.stream():
            if len(content) + len(chunk) > MAX_BYTES:
                raise HTTPException(413, "O áudio pode ter até 50 MB.")
            content.extend(chunk)
        if not content:
            raise HTTPException(400, "Escolha um áudio ou grave pelo microfone.")
        return await run_in_threadpool(transcribe_audio, content, idioma)
    finally:
        inference_lock.release()


app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="interface")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Copiloto Áudio")
    parser.add_argument("--porta", type=int, default=8765, help="Porta HTTP local")
    parser.add_argument("--baixar-modelo", action="store_true", help="Prepara o modelo sem iniciar a interface")
    args = parser.parse_args()
    if args.baixar_modelo:
        load_model()
        print("Modelo pronto para transcrição local.")
    else:
        uvicorn.run(app, host="127.0.0.1", port=args.porta)
