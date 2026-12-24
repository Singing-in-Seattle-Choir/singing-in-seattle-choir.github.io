#!/usr/bin/env python3
"""Test and deploy firebase/firestore.rules with the Firebase Rules API.

    python3 firebase/rules.py test     # check the rules on the real Rules engine
    python3 firebase/rules.py deploy   # test, then release them (if changed)

The test runs on Google's Rules engine, not a copy of it: the rules' own
lower() and RE2 regexes behave differently from JavaScript (lower() leaves
Cyrillic capitals as they are), so only the real engine tells.

Credentials: a service account key in GOOGLE_APPLICATION_CREDENTIALS (as in
CI; needs the Firebase Rules Admin role, `pip install google-auth requests`),
or else the login of the Firebase CLI on this computer (`firebase login`).
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

PROJECT = "singing-in-seattle-karaoke"
RULES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "firestore.rules")
API = "https://firebaserules.googleapis.com/v1/"

# isRude(): names a guest can't put in the queue, and names that must pass.
RUDE = ["хуй", "ХУЙ", "бля", "Бля!", "Блядь", "БЛЯДЬ", "ебать", "Ебать", "ебись", "долбоёб",
        "Долбоёб", "сука", "Сука", "СУКА", "сучка", "Говно", "Иван Жопа", "Мудак", "Пидор",
        "ЁБаный", "fuck", "FUCK", "Shithead", "whore", "slut", "Bastard", "pussy", "cock"]
FINE = ["Кир", "Нос корабля", "Сабля", "Употреблять", "Хернандес", "Херувим", "Сукачёв",
        "Мандарин", "Fukuda", "Pussycat Dolls", "Joe Cocker", "Shitake", "Глеб", "Небо", "НЕБО",
        "Себастьян", "Небольсин", "Ребекка", "Анна-Мария", "Ёбург", "Сергей", "Шебалин",
        "Лебедев", "Хлебников"]

# isTestimonial() and isTestimonialPrivate(): what a guest may send (True) or not.
OK = {"role": "visitor", "text": "Чудесный концерт!\nСпасибо.", "name": "Анна", "createdAt": "now", "status": "pending"}
TESTIMONIALS = [
    (OK, True),
    ({**OK, "role": "member", "detail": "2019"}, True),
    ({**OK, "text": "я" * 600, "name": "я" * 60}, True),
    ({**OK, "text": "я" * 601}, False),
    ({**OK, "text": " \n "}, False),
    ({**OK, "name": ""}, False),
    ({**OK, "name": "я" * 61}, False),
    ({**OK, "detail": "я" * 101}, False),
    ({**OK, "role": "admin"}, False),
    ({**OK, "status": "approved"}, False),
    ({**OK, "featured": True}, False),
    ({**OK, "email": "a@example.com"}, False),
    ({k: v for k, v in OK.items() if k != "name"}, False),
]
PRIVATE = [
    ({"social": True}, True),
    ({"social": False, "email": "a@example.com"}, True),
    ({"social": True, "event": "День рождения"}, True),
    ({"social": True, "event": ""}, True),
    ({"social": True, "event": "я" * 101}, False),
    ({"social": True, "event": 1}, False),
    ({"email": "a@example.com"}, False),
    ({"social": "yes"}, False),
    ({"social": True, "email": "a" * 201}, False),
    ({"social": True, "note": "x"}, False),
]


def token():
    if os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"):
        import google.auth
        import google.auth.transport.requests
        creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        creds.refresh(google.auth.transport.requests.Request())
        return creds.token
    cfg = os.path.expanduser("~/.config/configstore/firebase-tools.json")
    try:
        return json.load(open(cfg))["tokens"]["access_token"]
    except (OSError, KeyError) as e:
        sys.exit(f"No credentials: set GOOGLE_APPLICATION_CREDENTIALS or run `firebase login` ({e})")


def call(tok, method, path, body=None):
    req = urllib.request.Request(API + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + tok,
                                          "Content-Type": "application/json",
                                          "x-goog-user-project": PROJECT})
    try:
        with urllib.request.urlopen(req) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"{method} {path}: {e.code} {e.read().decode()[:1000]}")


def create(name):
    return {"auth": {"uid": "test"}, "method": "create",
            "path": "/databases/(default)/documents/t/x", "resource": {"data": {"name": name}}}


def test(tok, source):
    # 1. The whole file compiles (a read of the settings is allowed to anyone).
    r = call(tok, "POST", f"projects/{PROJECT}:test", {
        "source": {"files": [{"name": "firestore.rules", "content": source}]},
        "testSuite": {"testCases": [{"expectation": "ALLOW", "request": {
            "method": "get", "path": "/databases/(default)/documents/karaoke/settings"}}]}})
    bad = [i for i in r.get("issues", []) if i.get("severity") == "ERROR"]
    if bad or r["testResults"][0].get("state") != "SUCCESS":
        sys.exit(f"The rules don't compile or work: {bad or r['testResults']}")

    # 2. isRude() on its own, on the names above.
    fn = re.search(r"\n( *function isRude\(v\) \{.*?\n *\}\n)", source, re.S)
    if not fn:
        sys.exit("No isRude() in the rules")
    wrapper = ("rules_version = '2';\nservice cloud.firestore {\n"
               "  match /databases/{database}/documents {\n" + fn.group(1) +
               "    match /t/{id} { allow create: if !isRude(request.resource.data.name); }\n  }\n}\n")
    names = RUDE + FINE
    r = call(tok, "POST", f"projects/{PROJECT}:test", {
        "source": {"files": [{"name": "isRude.rules", "content": wrapper}]},
        "testSuite": {"testCases": [{"request": create(n), "expectation": "DENY" if n in RUDE else "ALLOW"}
                                    for n in names]}})
    wrong = [n for n, res in zip(names, r["testResults"]) if res.get("state") != "SUCCESS"]
    if wrong:
        sys.exit("isRude() is wrong on: " + ", ".join(wrong))
    print(f"Rules compile; isRude() is right on all {len(names)} names.")
    test_testimonials(tok, source)


def function(source, name):
    fn = re.search(r"\n( *)function " + name + r"\(.*?\n\1\}\n", source, re.S)
    if not fn:
        sys.exit(f"No {name}() in the rules")
    return fn.group(0)


def test_testimonials(tok, source):
    # 1. What a guest may send.
    wrapper = ("rules_version = '2';\nservice cloud.firestore {\n"
               "  match /databases/{database}/documents {\n" +
               "".join(function(source, f) for f in ("isText", "isTestimonial", "isTestimonialPrivate")) +
               "    match /t/{id} { allow create: if isTestimonial(request.resource.data); }\n"
               "    match /p/{id} { allow create: if isTestimonialPrivate(request.resource.data); }\n  }\n}\n")
    sent = [("t", *c) for c in TESTIMONIALS] + [("p", *c) for c in PRIVATE]
    run(tok, "testimonial.rules", wrapper, [
        (f"send {data}", {"request": {"auth": {"uid": "test"}, "method": "create",
                                      "path": f"/databases/(default)/documents/{where}/x",
                                      "resource": {"data": data}},
                          "expectation": "ALLOW" if ok else "DENY"}) for where, data, ok in sent])

    # 2. Who may read and change them, on the whole file. exists() stands for the hosts collection.
    guest = {"uid": "guest", "token": {}}
    google = {"uid": "google", "token": {"email": "someone@example.com", "email_verified": True}}
    cases = []
    for who, auth, host in (("nobody", None, False), ("a guest", guest, False),
                            ("a stranger", google, False), ("a host", google, True)):
        for path, status, method, ok in (
                ("testimonials/x", "approved", "get", True),
                ("testimonials/x", "approved", "list", True),
                ("testimonials/x", "pending", "get", host),
                ("testimonials/x", "pending", "update", host),
                ("testimonials/x", "approved", "delete", host),
                ("testimonialsPrivate/x", None, "get", host),
                ("testimonialsPrivate/x", None, "update", False),
                ("testimonialDevices/x", None, "get", host)):
            data = {**OK, "status": status} if status else {"social": True}
            request = {"method": method, "path": "/databases/(default)/documents/" + path}
            if auth:
                request["auth"] = auth
            if method == "update":
                request["resource"] = {"data": {**data, "status": "approved"}}
            cases.append((f"{who}: {method} {status or ''} {path}", {
                "request": request, "resource": {"data": data}, "expectation": "ALLOW" if ok else "DENY",
                "functionMocks": [{"function": "exists", "args": [{"anyValue": {}}], "result": {"value": host}}]}))
    run(tok, "firestore.rules", source, cases)
    print(f"Testimonials: all {len(sent) + len(cases)} cases are right.")


def run(tok, name, source, cases):
    r = call(tok, "POST", f"projects/{PROJECT}:test", {
        "source": {"files": [{"name": name, "content": source}]},
        "testSuite": {"testCases": [c for _, c in cases]}})
    bad = [i for i in r.get("issues", []) if i.get("severity") == "ERROR"]
    if bad:
        sys.exit(f"{name} doesn't compile: {bad}")
    wrong = [f"{what}: {res}" for (what, _), res in zip(cases, r["testResults"]) if res.get("state") != "SUCCESS"]
    if wrong:
        sys.exit("The testimonials rules are wrong on:\n" + "\n".join(wrong))


def deploy(tok, source):
    release = f"projects/{PROJECT}/releases/cloud.firestore"
    live = call(tok, "GET", release)
    if call(tok, "GET", live["rulesetName"])["source"]["files"][0]["content"] == source:
        print("The released rules are the same, nothing to do.")
        return
    ruleset = call(tok, "POST", f"projects/{PROJECT}/rulesets",
                   {"source": {"files": [{"name": "firestore.rules", "content": source}]}})
    call(tok, "PATCH", release, {"release": {"name": release, "rulesetName": ruleset["name"]}})
    print(f"Released {ruleset['name']} (was {live['rulesetName']}).")


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    if what not in ("test", "deploy"):
        sys.exit(__doc__)
    source = open(RULES, encoding="utf-8").read()
    tok = token()
    test(tok, source)
    if what == "deploy":
        deploy(tok, source)


if __name__ == "__main__":
    main()
