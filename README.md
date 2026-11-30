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

To shut down the backend, run the following commands:
``` /Netstat -ano | findstr :8000
 taskkill /PID {the specific PID} /F 
 ```

In another terminal, start the frontend:

```powershell
cd frontend
$env:EXPO_PUBLIC_API_URL = "http://localhost:8000"
npx expo start
```
To shut down the frontend, run the following commands:
``` Ctrl + C 
```

Create an account or log in with an email and password. Accounts, hashed
passwords, login sessions, and per-account chat history are stored in
`backend/luci.sqlite3` (override its path with `LUCI_DATABASE_PATH`). The
backend issues expiring bearer tokens; profile and chat requests require the
signed-in user's token. Chat messages are saved automatically and restored
after the user signs in again. Chat responses reveal word by word in the app.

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



# 11/6 notes
- focus on user auth / magic link sign in
- manually adding data instead of using the dummy data
- re-add the user popup questions / home screen / initial screen after the first question
- incorporate cancel question / prompt button
- fix incomplete questions / incorrect questions / questions that don't have the full info / irrelevant questions
- how to make ollama run smoother and quicker
- make the voice input last longer
- simulate the UI of existing bank pages

## Prototype additions

- Sign-up and login use server-verified email/password credentials. Passwords
  are stored as salted PBKDF2 hashes, and the backend issues expiring sessions.
- Chat exchanges are automatically stored per account in SQLite and restored
  when the account signs in again.
- The gear icon opens shared accessibility controls on every screen, including
  high contrast, dyslexia-friendly text, text size, line spacing, and pausing
  the chatbot orb animation.
- **Data generator** provides individual inputs for one synthetic account
  profile. Each field includes an explanation, and the entered values are sent
  to `POST /generate-data` for a scored preview and to update the profile used
  by chat. The profile also records the oldest credit-account age, applicable
  account types, monthly subscription total, and optional itemized subscription
  details so LUCI can answer those questions from user-provided data. The
  profile name defaults to the signed-in email and can be edited.
  Profiles are held in backend process memory, so they are lost when the
  backend restarts; this prototype does not persist financial profile data.
  The email is used as a temporary profile key, not as secure authentication.
- Voice recognition stays active across pauses. Tap **Stop & send** when the
  full question is ready; the question is not submitted on the first pause.
- **Cancel question** aborts the pending chat request. The backend watches for
  the disconnected request and cancels its asynchronous agent invocation.
- Frequently asked questions are hidden behind **See frequently asked
  questions** in the chat. Vague short prompts receive a clarification, and
  topics outside LUCI's finance scope receive a brief apology and resource
  suggestions.
