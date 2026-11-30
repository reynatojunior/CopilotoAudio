# Copiloto Áudio

Aplicação local para transcrever arquivos de áudio e gravações feitas pelo microfone. A interface permite ouvir o áudio, revisar a transcrição e copiar o texto ou baixar um arquivo `.txt`.

## Executar no Windows

Abra o PowerShell na pasta `CopilotoAudio`. Use Python 3.13 de 64 bits.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

Abra [Copiloto Áudio](http://127.0.0.1:8765). Para escolher outra porta, inicie o servidor com `app.py --porta 8766` e abra o endereço correspondente.

Na primeira transcrição, o aplicativo baixa o modelo multilíngue `small` do Faster Whisper. O mesmo download pode ser feito antecipadamente com `.\.venv\Scripts\python.exe app.py --baixar-modelo`. Os arquivos do modelo ficam em `.runtime/models/`. Com o modelo instalado, a transcrição funciona offline.

## Usar

1. Em **Arquivo**, arraste ou selecione um áudio. Em **Microfone**, inicie a gravação, permita o acesso no navegador e pare quando terminar.
2. Ouça o áudio se desejar e selecione **Português** ou **Detectar automaticamente**.
3. Clique em **Transcrever áudio**. Revise o resultado, copie o texto ou baixe o arquivo `.txt`.

O aplicativo aceita até 50 MB e 30 minutos por áudio. Entre os formatos aceitos estão MP3, WAV, M4A, OGG, FLAC e WebM. Para gravar, abra o endereço local em um navegador com acesso ao microfone.

O áudio e o texto são processados localmente, sem envio a serviços de transcrição. O aplicativo mantém o áudio e o texto em memória durante o uso. Em recarregamentos, selecione ou grave o áudio novamente.

Para máquinas mais lentas, defina `$env:COPILOTO_AUDIO_MODELO = "base"` antes de iniciar. Essa configuração também aceita o caminho para uma pasta local de modelo já baixado, por exemplo, para instalar em um ambiente sem internet.

Motor de transcrição [Faster Whisper](https://github.com/SYSTRAN/faster-whisper).
