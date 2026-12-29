import json

from django.conf import settings
from django.contrib.staticfiles import finders
from django.templatetags.static import static
from django.test import SimpleTestCase, override_settings

from .views import OFFLINE_ASSETS


@override_settings(ALLOWED_HOSTS=["testserver"], SECURE_SSL_REDIRECT=False)
class PageTests(SimpleTestCase):
    def test_app_page_and_security_headers(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        policy = response["Content-Security-Policy"]
        self.assertIn("script-src 'self'", policy)
        self.assertNotIn("unsafe", policy)
        self.assertIn("camera=(self)", response["Permissions-Policy"])
        self.assertEqual(response["X-Frame-Options"], "DENY")
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")

    def test_page_has_nothing_the_policy_would_block_and_no_third_party(self):
        html = self.client.get("/").content.decode()
        self.assertNotIn(" style=", html)
        self.assertNotRegex(html, r"<script(?![^>]*\bsrc=)")
        self.assertNotRegex(html, r'src="https?:')

    def test_only_reads_are_accepted(self):
        self.assertEqual(self.client.post("/").status_code, 405)

    def test_service_worker_lists_every_offline_file(self):
        response = self.client.get("/sw.js")
        self.assertEqual(response["Content-Type"], "text/javascript; charset=utf-8")
        for name in OFFLINE_ASSETS:
            self.assertIn(static(name), response.content.decode())

    def test_manifest_and_health(self):
        manifest = self.client.get("/manifest.webmanifest").json()
        self.assertEqual(manifest["display"], "standalone")
        self.assertEqual(self.client.get("/healthz").content, b"ok")

    @override_settings(SECURE_SSL_REDIRECT=True)
    def test_plain_http_is_redirected_except_health(self):
        self.assertEqual(self.client.get("/").status_code, 301)
        self.assertEqual(self.client.get("/healthz").status_code, 200)


class TranslationTests(SimpleTestCase):
    def test_every_language_has_every_text(self):
        with open(finders.find("i18n.json"), encoding="utf-8") as handle:
            languages = json.load(handle)
        self.assertEqual(set(languages), {"en", "ur", "hi"})
        for code, strings in languages.items():
            self.assertEqual(set(strings), set(languages["en"]), code)
            self.assertTrue(all(strings.values()), code)

    def test_every_key_used_in_the_app_is_translated(self):
        import re

        template = (settings.BASE_DIR / "web/templates/web/app.html").read_text(encoding="utf-8")
        script = (settings.BASE_DIR / "static/js/app.js").read_text(encoding="utf-8")
        used = set(re.findall(r'data-t="(\w+)"', template)) | set(re.findall(r"'(error_\w+)'", script))
        with open(finders.find("i18n.json"), encoding="utf-8") as handle:
            english = json.load(handle)["en"]
        self.assertEqual(used - set(english), set())
