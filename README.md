# Fall26-WiCSE-Shadowing


## Run the app

Start Ollama and make sure the model configured in `backend\agent.py` is
available (`ollama pull llama3.2` for the current configuration).

In one terminal, start the backend:

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt 
$env:LUCI_ADMIN_EMAILS = "admin@luci.local"
$env:GOOGLE_OAUTH_CLIENT_ID = "ID"
uvicorn api:app --host 0.0.0.0 --port 8000
```

In another terminal, start the frontend:

```powershell
cd frontend
$env:EXPO_PUBLIC_API_URL = "http://localhost:8000"
$env:EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = "ID"
npx expo start --web
```

Standard users sign in with Google. New Google users are sent to profile setup;
returning Google users go directly to chat. Admins choose **Continue as admin**
and create or log in to a local account using the existing email/password flow.
Admin access is enforced by the backend and granted only to identifiers in
`LUCI_ADMIN_EMAILS`; the button itself does not grant privileges. Set that
environment variable to one or more comma-separated local admin identifiers
before starting the backend. These do not need to be real email addresses.
Do not commit credentials to the repo.

Voice input uploads audio to the authenticated `/transcribe` endpoint. The
backend runs faster-whisper's `base.en` model locally on CPU with int8
quantization. The model downloads automatically on the first transcription,
so the backend needs internet access once; audio is not sent to a browser
speech-recognition service.

Create a Google OAuth **Web application** client in Google Cloud Console. Add
the frontend's local web origin (usually `http://localhost:8081`) as an
authorized JavaScript origin. Set its client ID in both
`GOOGLE_OAUTH_CLIENT_ID` in the backend terminal and
`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in the frontend terminal. The client ID is
public; do not put a client secret in the frontend. If the OAuth consent
screen is in Testing mode, add the Google accounts you will use as test users.

Accounts, salted password hashes, sessions, profiles, and per-account chat
history are stored in `backend/luci.sqlite3` (override its path with
`LUCI_DATABASE_PATH`). The backend issues expiring bearer tokens; profile and
chat requests require the signed-in user's token. Chat messages are saved
automatically and restored after the user signs in again. Assistant responses
stream into the chat as they are generated for both typed and voice questions.

Admins can open **View users** to inspect standard users' saved chat history or
edit their profile. Profile edits are saved to the shared database and are
used by the user's subsequent chat requests. **Test LUCI** opens the standard
chat screen.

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
