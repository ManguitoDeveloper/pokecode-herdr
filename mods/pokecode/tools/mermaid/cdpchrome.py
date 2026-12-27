import base64
import contextlib
import fcntl
import json
import os
import shutil
import signal
import subprocess
import tempfile

PROFILE_PREFIX = "pokecode-mmd-"
SCALE = 2
MAX_PIXELS_WIDE = 4096
MAX_PIXELS_TALL = 16384
LIB_SHA384 = "EOXBFmc3gx5mb+vn0vPvvGqACToJD24hhacX5Yx+8NUUQrHIle/Qi5Bg9o3zKwW2"
CSP = (
    f"default-src 'none'; script-src 'sha384-{LIB_SHA384}'; style-src 'unsafe-inline'; "
    "img-src data:; font-src data:"
)
FLAGS = [
    "--headless=new",
    "--remote-debugging-pipe",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--mute-audio",
    "--proxy-server=127.0.0.1:9",
    "--proxy-bypass-list=<-loopback>",
    "--host-resolver-rules=MAP * ~NOTFOUND",
    "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--use-mock-keychain",
]
INIT_JS = """function (theme, vars) {
  const config = {
    startOnLoad: false,
    securityLevel: "strict",
    theme: theme,
    maxTextSize: 50000,
    maxEdges: 500,
    fontFamily: "-apple-system, system-ui, sans-serif",
  };
  if (theme === "paper") {
    config.theme = "base";
    config.themeVariables = {
      primaryColor: vars.fill,
      primaryTextColor: vars.ink,
      primaryBorderColor: vars.ink,
      lineColor: vars.line,
      textColor: vars.ink,
      background: "transparent",
    };
  }
  mermaid.initialize(config);
}"""
RENDER_JS = """async function (source, n) {
  const out = document.getElementById("out");
  out.replaceChildren();
  const id = "m" + n;
  try {
    const { svg } = await mermaid.render(id, source);
    out.innerHTML = svg;
    const el = out.querySelector("svg");
    const natural = parseFloat(el.style.maxWidth) || el.viewBox.baseVal.width;
    el.style.maxWidth = "none";
    el.setAttribute("width", natural);
    el.removeAttribute("height");
    const box = out.getBoundingClientRect();
    return { ok: true, w: box.width, h: box.height };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  } finally {
    const stray = document.getElementById("d" + id);
    if (stray) stray.remove();
  }
}"""
PAGE = (
    '<!doctype html><html><head><meta charset="utf-8">'
    '<meta http-equiv="Content-Security-Policy" content="%s">'
    "<style>html,body{margin:0;background:transparent}"
    "#out{display:block;width:max-content;margin:0;padding:0}</style>"
    "<script>%s</script></head><body><div id=\"out\"></div></body></html>"
)


class ChromeGone(Exception):
    pass


def high(fd):
    moved = fcntl.fcntl(fd, fcntl.F_DUPFD_CLOEXEC, 10)
    os.close(fd)
    return moved


class Chrome:
    def __init__(self, path):
        self.path = path
        self.seq = 0
        self.buffer = b""
        self.session = None
        self.proc = None
        self.profile = None

    def __enter__(self):
        self.profile = tempfile.mkdtemp(prefix=PROFILE_PREFIX)
        to_r, to_w = os.pipe()
        from_r, from_w = os.pipe()
        to_r, from_w = high(to_r), high(from_w)

        def child():
            os.dup2(to_r, 3)
            os.dup2(from_w, 4)
            os.closerange(5, 256)
            os.setsid()

        argv = [self.path, "--user-data-dir=" + self.profile] + FLAGS + ["about:blank"]
        try:
            self.proc = subprocess.Popen(
                argv,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                preexec_fn=child,
                close_fds=False,
            )
        except BaseException:
            for fd in (to_r, to_w, from_r, from_w):
                os.close(fd)
            shutil.rmtree(self.profile, ignore_errors=True)
            raise
        os.close(to_r)
        os.close(from_w)
        self.writer = os.fdopen(to_w, "wb", buffering=0)
        self.reader = os.fdopen(from_r, "rb", buffering=0)
        return self

    def __exit__(self, *_):
        signal.alarm(0)
        with contextlib.suppress(Exception):
            self.writer.close()
        try:
            self.proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            pass
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(self.proc.pid, signal.SIGKILL)
        self.proc.wait()
        with contextlib.suppress(Exception):
            self.reader.close()
        shutil.rmtree(self.profile, ignore_errors=True)
        return False

    def call(self, method, params=None):
        self.seq += 1
        message = {"id": self.seq, "method": method, "params": params or {}}
        if self.session:
            message["sessionId"] = self.session
        self.writer.write(json.dumps(message).encode() + b"\0")
        while True:
            while b"\0" not in self.buffer:
                chunk = self.reader.read(65536)
                if not chunk:
                    raise ChromeGone()
                self.buffer += chunk
            raw, self.buffer = self.buffer.split(b"\0", 1)
            reply = json.loads(raw)
            if reply.get("id") != self.seq:
                continue
            if "error" in reply:
                raise ValueError(reply["error"])
            return reply["result"]

    def open_page(self, library, theme, vars=None):
        target = self.call("Target.createTarget", {"url": "about:blank"})["targetId"]
        attach = {"targetId": target, "flatten": True}
        self.session = self.call("Target.attachToTarget", attach)["sessionId"]
        self.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": 2400, "height": 800, "deviceScaleFactor": SCALE, "mobile": False},
        )
        clear = {"color": {"r": 0, "g": 0, "b": 0, "a": 0}}
        self.call("Emulation.setDefaultBackgroundColorOverride", clear)
        frame = self.call("Page.getFrameTree")["frameTree"]["frame"]["id"]
        html = PAGE % (CSP, library)
        self.call("Page.setDocumentContent", {"frameId": frame, "html": html})
        found = self.call("Runtime.evaluate", {"expression": "document"})
        self.document = found["result"]["objectId"]
        self.invoke(INIT_JS, [theme, vars])

    def invoke(self, function, arguments):
        reply = self.call(
            "Runtime.callFunctionOn",
            {
                "functionDeclaration": function,
                "objectId": self.document,
                "awaitPromise": True,
                "returnByValue": True,
                "arguments": [{"value": value} for value in arguments],
            },
        )
        if "exceptionDetails" in reply:
            return {"ok": False, "error": reply["exceptionDetails"].get("text", "render")}
        return reply["result"].get("value")

    def capture(self, width, height):
        scale = min(1.0, MAX_PIXELS_WIDE / SCALE / width, MAX_PIXELS_TALL / SCALE / height)
        clip = {"x": 0, "y": 0, "width": width, "height": height, "scale": scale}
        shot = self.call(
            "Page.captureScreenshot",
            {"format": "png", "captureBeyondViewport": True, "clip": clip},
        )
        return base64.b64decode(shot["data"]), scale
