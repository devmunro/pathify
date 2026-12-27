# Pathify 🏔️

**Discover a trail, plan a route, and keep a record of the hike.**

Pathify is a hiking companion app with a React Native and Expo mobile client, a FastAPI backend, and MongoDB storage.

<img src="https://github.com/user-attachments/assets/830f50ff-a6d3-4e1b-834e-2e38532cad8a" width="500" alt="Pathify hiking app screens" />

## Features

- Browse featured hikes and explore mapped trails.
- Plan and save custom routes.
- Record GPS tracks and review past hikes.
- Sign in and manage routes through the API.

## Tech stack

- **Mobile:** React Native, Expo, Expo Router, Mapbox and React Native Maps.
- **API:** Python, FastAPI, MongoDB and Motor.

## Run locally

### Mobile app

From the repository root:

```bash
cd pathify-app
npm install
npx expo start
```

Open the app with Expo Go or an available simulator.

### API

In a second terminal, from the repository root:

```bash
cd server
python -m venv .venv
```

Activate the environment, then install dependencies and start the API:

```bash
# macOS / Linux
source .venv/bin/activate

# Windows PowerShell
.\.venv\Scripts\Activate.ps1
```

```bash
pip install -r requirements.txt
python app.py
```

The API needs `MONGODB_URI` and `JWT_SECRET`. Google sign-in also needs the relevant Google client ID. Set these in `server/.env`; see `server/core/config.py` for the available configuration.

---

Made with ❤️ by [David Munro](https://github.com/devmunro)
