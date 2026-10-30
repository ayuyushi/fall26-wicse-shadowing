# Fall26-WiCSE-Shadowing


## Run the app

Start Ollama and make sure the model configured in `backend\agent.py` is
available (`ollama pull llama3.2` for the current configuration).

In one terminal, start the backend:

```powershell
cd backend
.\venv\Scripts\Activate.ps1
uvicorn api:app --host 0.0.0.0 --port 8000
```

In another terminal, start the frontend:

```powershell
cd frontend
$env:EXPO_PUBLIC_API_URL = "http://localhost:8000"
npx expo start
```

The frontend sends chat requests to the backend's `/chat` endpoint, which
invokes the Ollama agent. For a physical phone, set `EXPO_PUBLIC_API_URL` to
the computer's LAN address (for example, `http://192.168.1.20:8000`) before
starting Expo; the phone and computer must be on the same network. Android
emulators may use `http://10.0.2.2:8000`.

The **Use voice** button uses the device or browser speech-recognition service
to transcribe a question, then sends the resulting text to the same `/chat`
endpoint, which invokes the Ollama model configured in `backend/agent.py`
(currently `llama3.2`). On iOS or Android, this native module requires a
development build instead of Expo Go. Build and launch it with
`npx expo run:android` or `npx expo run:ios`. On web, speech recognition
depends on browser support and microphone permission.
