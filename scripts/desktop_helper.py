"""JARVIS desktop automation helper for Windows.

Invoked by the Node agent as:
    python scripts/desktop_helper.py <action> --args "<json>"

Every action prints a single JSON line: {"ok": true, ...} or {"ok": false, "error": "..."}.
Only the actions defined here can ever run - this is the entire desktop surface.
"""

import argparse
import glob
import json
import os
import subprocess
import sys
import time

ACTIONS = {}


def action(fn):
    ACTIONS[fn.__name__] = fn
    return fn


def _start_menu_roots():
    roots = []
    for env in ("APPDATA", "PROGRAMDATA"):
        base = os.environ.get(env)
        if base:
            roots.append(os.path.join(base, "Microsoft", "Windows", "Start Menu", "Programs"))
    return [r for r in roots if os.path.isdir(r)]


def _scan_apps():
    apps = {}
    for root in _start_menu_roots():
        for lnk in glob.glob(os.path.join(root, "**", "*.lnk"), recursive=True):
            name = os.path.splitext(os.path.basename(lnk))[0].strip()
            if name and name.lower() not in apps:
                apps[name.lower()] = {"name": name, "path": lnk}
    return sorted(apps.values(), key=lambda a: a["name"].lower())


ALIASES = {
    "vs code": "visual studio code",
    "vscode": "visual studio code",
    "code": "visual studio code",
    "chrome": "google chrome",
    "terminal": "terminal",
    "cmd": "command prompt",
    "powershell": "windows powershell",
    "browser": "google chrome",
    "explorer": "file explorer",
}

# Curated system executables for apps that have no Start Menu shortcut.
SYSTEM_APPS = {
    "notepad": "notepad.exe",
    "calculator": "calc.exe",
    "calc": "calc.exe",
    "paint": "mspaint.exe",
    "file explorer": "explorer.exe",
    "explorer": "explorer.exe",
    "command prompt": "cmd.exe",
    "powershell": "powershell.exe",
    "task manager": "taskmgr.exe",
    "control panel": "control.exe",
    "snipping tool": "snippingtool.exe",
}


def _resolve_app(name):
    query = ALIASES.get(str(name).lower().strip(), str(name).lower().strip())
    apps = _scan_apps()
    for app in apps:
        if app["name"].lower() == query:
            return app
    for app in apps:
        if app["name"].lower().startswith(query):
            return app
    for app in apps:
        if query in app["name"].lower():
            return app
    return None


@action
def list_apps():
    apps = _scan_apps()
    return {"ok": True, "count": len(apps), "apps": apps[:80]}


@action
def open_app(name):
    query = ALIASES.get(str(name).lower().strip(), str(name).lower().strip())
    match = _resolve_app(name)
    if match:
        os.startfile(match["path"])  # noqa: S606 - launching a resolved Start Menu shortcut
        time.sleep(2.0)
        return {"ok": True, "opened": match["name"], "path": match["path"]}
    system_exe = SYSTEM_APPS.get(query)
    if system_exe:
        subprocess.Popen([system_exe], shell=False)  # noqa: S603 - curated executable allowlist
        time.sleep(1.5)
        return {"ok": True, "opened": query.title(), "path": system_exe}
    return {"ok": False, "error": f'Could not find an application named "{name}".', "hint": "Use list_apps to see installed applications."}


@action
def open_path(path):
    if not path or not os.path.exists(path):
        return {"ok": False, "error": f'Path does not exist: "{path}".'}
    code = None
    for candidate in ("code.cmd", "code"):
        found = None
        for dir_entry in os.environ.get("PATH", "").split(os.pathsep):
            candidate_path = os.path.join(dir_entry, candidate)
            if os.path.isfile(candidate_path):
                found = candidate_path
                break
        if found:
            code = found
            break
    if code:
        subprocess.Popen(["cmd", "/c", "code", path], cwd=path)  # noqa: S603 - fixed binary, validated path
        return {"ok": True, "openedIn": "VS Code", "path": path}
    os.startfile(path)  # noqa: S606 - opens in Explorer
    return {"ok": True, "openedIn": "File Explorer", "path": path}


def _desktop():
    from pywinauto import Desktop

    return Desktop(backend="uia")


@action
def list_windows():
    windows = []
    try:
        for win in _desktop().windows():
            try:
                title = (win.window_text() or "").strip()
                if not title or not win.is_visible():
                    continue
                windows.append({"title": title[:120], "class": (win.class_name() or "")[:80]})
            except Exception:
                continue
    except Exception as exc:
        return {"ok": False, "error": f"Could not enumerate windows: {exc}"}
    seen, unique = set(), []
    for win in windows:
        key = win["title"].lower()
        if key in seen:
            continue
        seen.add(key)
        unique.append(win)
    return {"ok": True, "count": len(unique), "windows": unique[:40]}


@action
def switch_window(title):
    query = str(title or "").lower().strip()
    try:
        for win in _desktop().windows():
            try:
                text = (win.window_text() or "").strip()
                if text and win.is_visible() and query in text.lower():
                    win.set_focus()
                    return {"ok": True, "switchedTo": text}
            except Exception:
                continue
    except Exception as exc:
        return {"ok": False, "error": f"Could not switch windows: {exc}"}
    return {"ok": False, "error": f'No visible window matching "{title}".'}


@action
def close_window(title):
    query = str(title or "").lower().strip()
    try:
        for win in _desktop().windows():
            try:
                text = (win.window_text() or "").strip()
                if text and win.is_visible() and query in text.lower():
                    win.close()
                    return {"ok": True, "closed": text}
            except Exception:
                continue
    except Exception as exc:
        return {"ok": False, "error": f"Could not close windows: {exc}"}
    return {"ok": False, "error": f'No visible window matching "{title}".'}


@action
def active_window():
    import pygetwindow as gw

    win = gw.getActiveWindow()
    return {"ok": True, "title": win.title if win else None}


@action
def close_active():
    import pygetwindow as gw

    win = gw.getActiveWindow()
    if not win:
        return {"ok": False, "error": "No active window."}
    title = win.title
    win.close()
    return {"ok": True, "closed": title}


def _gui():
    import pyautogui

    pyautogui.FAILSAFE = True  # slam mouse into a corner to abort
    return pyautogui


@action
def type_text(text):
    gui = _gui()
    text = str(text or "")
    if not text:
        return {"ok": False, "error": "Nothing to type."}
    if all(ord(ch) < 128 for ch in text):
        gui.write(text, interval=0.005)
    else:
        import tkinter

        root = tkinter.Tk()
        root.withdraw()
        root.clipboard_clear()
        root.clipboard_append(text)
        root.update()
        gui.hotkey("ctrl", "v")
        root.destroy()
    return {"ok": True, "typed": len(text)}


@action
def press_keys(keys):
    gui = _gui()
    keys = [str(k).lower().strip() for k in (keys or []) if str(k).strip()]
    if not keys:
        return {"ok": False, "error": "No keys given."}
    if len(keys) == 1:
        gui.press(keys[0])
    else:
        gui.hotkey(*keys)
    return {"ok": True, "keys": keys}


@action
def click(x, y):
    gui = _gui()
    gui.click(int(x), int(y))
    return {"ok": True, "clicked": [int(x), int(y)]}


@action
def scroll(amount):
    gui = _gui()
    gui.scroll(int(amount))
    return {"ok": True, "scrolled": int(amount)}


@action
def screenshot(out_path):
    gui = _gui()
    image = gui.screenshot()
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    image.save(out_path)
    return {"ok": True, "path": out_path, "width": image.size[0], "height": image.size[1]}


@action
def screen_info():
    gui = _gui()
    width, height = gui.size()
    return {"ok": True, "width": width, "height": height}


@action
def ocr(image_path):
    if not image_path or not os.path.exists(image_path):
        return {"ok": False, "error": "No screenshot image to read."}
    try:
        from PIL import Image
        import winocr

        image = Image.open(image_path)
        if hasattr(winocr, "recognize_pil_sync"):
            result = winocr.recognize_pil_sync(image, "en-US")
        else:
            import asyncio

            result = asyncio.run(winocr.recognize_pil(image, "en-US"))
        text = result.get("text", "") if isinstance(result, dict) else getattr(result, "text", "")
        text = text or ""
        if not text.strip():
            return {"ok": True, "engine": "windows-ocr", "text": "", "note": "No readable text was found on screen."}
        return {"ok": True, "engine": "windows-ocr", "text": text[:6000]}
    except Exception as exc:
        return {"ok": False, "error": f"OCR is unavailable on this machine ({type(exc).__name__}: {exc}). A screenshot was still captured."}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action")
    parser.add_argument("--args", default="{}")
    ns = parser.parse_args()

    fn = ACTIONS.get(ns.action)
    if not fn:
        print(json.dumps({"ok": False, "error": f'Unknown action "{ns.action}". Available: {", ".join(sorted(ACTIONS))}'}))
        return 1
    try:
        kwargs = json.loads(ns.args or "{}")
        if not isinstance(kwargs, dict):
            raise ValueError("--args must be a JSON object")
        result = fn(**kwargs)
    except TypeError as exc:
        result = {"ok": False, "error": f"Bad arguments: {exc}"}
    except Exception as exc:
        result = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
