# FogVision

A phone web app that cleans up the back camera's picture in fog, live. Django serves the app; the
picture is processed on the phone's GPU and is never uploaded.

**Safety:** a helper only. It cannot show what the camera cannot see, and the driver should not hold
or watch the phone. The app must never tell the driver that the road is clear.

## The three rules

1. **Fast:** no frontend build step or framework, one render per camera frame, hashed and
   Brotli-compressed static files, offline cache.
2. **Secure:** production settings by default, strict Content-Security-Policy, camera permission for
   this site only, no third-party scripts, no accounts, no tracking.
3. **Scalable:** the server keeps no state, so add copies behind a load balancer and put a CDN in front
   of `/static/`. Switch to PostgreSQL with `DATABASE_URL` when data is added.

## Run on your computer

Needs Python 3.12 or newer.

```sh
python3.13 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
DJANGO_DEBUG=1 python manage.py runserver
```

Open http://localhost:8000. Browsers allow the camera only on `localhost` or `https://`, so testing on
a phone needs an https address (a deployment or an https tunnel).

## Test

```sh
DJANGO_DEBUG=1 python manage.py test
```

## Deploy

```sh
docker build -t fogvision .
docker run -p 8000:8000 -e DJANGO_SECRET_KEY=... -e DJANGO_ALLOWED_HOSTS=example.com -e DJANGO_BEHIND_PROXY=1 fogvision
```

Put it behind an https proxy (most hosting platforms provide one). See `.env.example` for settings.
`GET /healthz` is the health check.

## Layout

```
config/            settings, urls, wsgi
web/               pages, service worker, manifest, tests
static/js/         app.js (screens, camera), pipeline.js and shaders.js (fog filter)
static/i18n.json   English, Urdu, Hindi texts
licenses/          licences of code from others (see THIRD_PARTY.md)
```

## Detection limits

The detector is a general COCO model; it does not know rickshaws or carts. A simple bright-pair finder
(`static/js/lights.js`) adds a "lights ahead" warning for headlights. On seven fog photos it found two
headlight pairs, was fooled by building lamps in one, and missed lamps that blur into one glow.

## Next

1. Better headlight and tail light detection (track lights over time, ignore fixed lamps).
2. Record real fog video and measure what is missed.
3. Train for local vehicles.
