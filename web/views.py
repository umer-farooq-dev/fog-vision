import hashlib
import json
from functools import lru_cache

from django.conf import settings
from django.contrib.staticfiles import finders
from django.http import HttpResponse, JsonResponse
from django.shortcuts import render
from django.template.loader import get_template
from django.templatetags.static import static
from django.views.decorators.http import require_safe

# Everything the app needs to run without a network.
OFFLINE_ASSETS = (
    "css/app.css",
    "js/shaders.js",
    "js/pipeline.js",
    "js/lights.js",
    "js/alerts.js",
    "js/app.js",
    "i18n.json",
    "icons/icon.svg",
    "icons/icon-192.png",
    "icons/icon-512.png",
)

# Large detection files: saved the first time they are used, kept across app updates.
AI_ASSETS = (
    "js/detect-worker.js",
    "vendor/mediapipe/vision_bundle.mjs",
    "vendor/mediapipe/vision_wasm_module_internal.js",
    "vendor/mediapipe/vision_wasm_module_internal.wasm",
    "models/efficientdet_lite0.tflite",
    "models/efficientdet_lite0_fp16.tflite",
)


def _asset_version():
    """Changes whenever a cached file or the page changes, so phones pick up updates."""
    digest = hashlib.sha256(get_template("web/app.html").template.source.encode())
    for name in OFFLINE_ASSETS + ("js/detect-worker.js",):
        with open(finders.find(name), "rb") as handle:
            digest.update(handle.read())
    return digest.hexdigest()[:12]


_cached_asset_version = lru_cache(maxsize=1)(_asset_version)


@require_safe
def app(request):
    response = render(request, "web/app.html", {"offline": not settings.DEBUG})
    response["Cache-Control"] = "no-cache"
    return response


@require_safe
def service_worker(request):
    # Served from the root so that it covers the whole site.
    version = _asset_version() if settings.DEBUG else _cached_asset_version()
    context = {
        "version": version,
        "assets": json.dumps(["/"] + [static(name) for name in OFFLINE_ASSETS]),
        "ai_assets": json.dumps([static(name) for name in AI_ASSETS]),
    }
    response = render(request, "web/sw.js", context, content_type="text/javascript; charset=utf-8")
    response["Cache-Control"] = "no-cache"
    return response


@require_safe
def manifest(request):
    return JsonResponse(
        {
            "name": "FogVision",
            "short_name": "FogVision",
            "start_url": "/",
            "scope": "/",
            "display": "standalone",
            "background_color": "#0b0d12",
            "theme_color": "#0b0d12",
            "icons": [
                {"src": static("icons/icon-192.png"), "sizes": "192x192", "type": "image/png"},
                {"src": static("icons/icon-512.png"), "sizes": "512x512", "type": "image/png", "purpose": "any maskable"},
            ],
        },
        content_type="application/manifest+json",
    )


@require_safe
def healthz(request):
    response = HttpResponse("ok", content_type="text/plain")
    response["Cache-Control"] = "no-store"
    return response
