"""EGBE HR guide: easy wording + ALL tabs + full workflow charts. Pages stay filled."""
from __future__ import annotations

from pathlib import Path
import math

from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor, white
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph
from reportlab.lib.styles import ParagraphStyle

OUT_DIR = Path(__file__).resolve().parent
OUT = OUT_DIR / "EGBE-HR-System-Flows.pdf"
LOGO = Path(__file__).resolve().parents[1] / "server" / "assets" / "egbe-logo.png"

GREEN = HexColor("#1c7a35")
GREEN_DEEP = HexColor("#0f4a22")
GOLD = HexColor("#f0b501")
GOLD_DARK = HexColor("#d89400")
INK = HexColor("#12281a")
MUTED = HexColor("#5a6a5f")
PAPER = HexColor("#f3f6f1")
LINE = HexColor("#b7cbb4")
GOLD_FILL = HexColor("#fdf3cd")
GREEN_FILL = HexColor("#e6f5dc")
CARD = HexColor("#ffffff")

W, H = A4
M = 10 * mm
LEFT = M
RIGHT = W - M
CW = RIGHT - LEFT
TOP = H - 22 * mm
BOTTOM = 12 * mm

P = ParagraphStyle("p", fontName="Helvetica", fontSize=8.5, leading=11.2, textColor=INK)
PM = ParagraphStyle("pm", fontName="Helvetica", fontSize=8, leading=10.5, textColor=MUTED)
PT = ParagraphStyle("pt", fontName="Helvetica", fontSize=7.5, leading=9.8, textColor=INK)
PN = ParagraphStyle("pn", fontName="Helvetica-Bold", fontSize=7.8, leading=10, textColor=GREEN_DEEP)


class G:
    def __init__(self):
        self.c = canvas.Canvas(str(OUT), pagesize=A4)
        self.c.setTitle("EGBE HR — Complete System Guide")
        self.c.setAuthor("EGBE Group")
        self.page = 1
        self.y = TOP
        self.header()

    def header(self):
        c = self.c
        c.setFillColor(GREEN_DEEP)
        c.rect(0, H - 16 * mm, W, 16 * mm, fill=1, stroke=0)
        c.setFillColor(GOLD)
        c.rect(0, H - 17.1 * mm, W, 1.1 * mm, fill=1, stroke=0)
        if LOGO.exists():
            c.drawImage(str(LOGO), LEFT, H - 14.5 * mm, height=10 * mm, preserveAspectRatio=True, mask="auto")
        c.setFillColor(white)
        c.setFont("Helvetica-Bold", 10)
        c.drawString(LEFT + 14 * mm, H - 8 * mm, "EGBE GROUP")
        c.setFillColor(GOLD)
        c.setFont("Helvetica", 6.5)
        c.drawString(LEFT + 14 * mm, H - 12 * mm, "Complete guide · easy words · every tab · full workflow charts")
        c.setFillColor(white)
        c.setFont("Helvetica", 8)
        c.drawRightString(RIGHT, H - 8 * mm, f"{self.page}")
        self.y = TOP

    def new_page(self):
        self.fill_rest_if_any()
        self.c.showPage()
        self.page += 1
        self.header()

    def room(self):
        return self.y - BOTTOM

    def need(self, h):
        if self.y - h < BOTTOM:
            self.new_page()

    def gap(self, dy=4):
        self.y -= dy

    def para(self, text, style=P, after=3):
        para = Paragraph(text, style)
        _, h = para.wrap(CW, 500)
        self.need(h + after)
        para.drawOn(self.c, LEFT, self.y - h)
        self.y -= h + after

    def band(self, title):
        self.need(16)
        c = self.c
        c.setFillColor(GREEN_DEEP)
        c.roundRect(LEFT, self.y - 12, CW, 12, 3, fill=1, stroke=0)
        c.setFillColor(GOLD)
        c.rect(LEFT, self.y - 12, 2.5, 12, fill=1, stroke=0)
        c.setFillColor(white)
        c.setFont("Helvetica-Bold", 8.5)
        c.drawString(LEFT + 7, self.y - 8.5, title)
        self.y -= 16

    def sub(self, title):
        self.need(12)
        self.c.setFillColor(GREEN_DEEP)
        self.c.setFont("Helvetica-Bold", 8.5)
        self.c.drawString(LEFT, self.y, title)
        self.c.setStrokeColor(GOLD)
        self.c.setLineWidth(1.2)
        self.c.line(LEFT, self.y - 1.5, LEFT + 90, self.y - 1.5)
        self.y -= 10

    def fill_rest_if_any(self):
        """If a large empty band remains, paint a tips panel so the page is not half-blank."""
        leftover = self.room()
        if leftover < 48:
            return
        h = leftover - 2
        top = self.y
        c = self.c
        c.setFillColor(PAPER)
        c.setStrokeColor(LINE)
        c.roundRect(LEFT, BOTTOM, CW, h, 5, fill=1, stroke=1)
        c.setFillColor(GREEN_DEEP)
        c.setFont("Helvetica-Bold", 8)
        c.drawString(LEFT + 8, top - 12, "Quick tips (this page)")
        tips = [
            "Green box = a step. Gold box = important result. Gold diamond = a yes/no question.",
            "Yes arrows go forward. No arrows go down into a grey waiting/blocked state.",
            "Office creates staff, workers, and client logins. Only the first admin self-registers.",
            "Clock needs today’s accepted shift and GPS at that shift’s site — not any random site.",
            "Lock timesheets before payroll and client invoices. Missing rates block clean billing.",
            "Website candidates sync into HR; permanently deleted WordPress candidates are pruned on Sync.",
            "Password reset emails need SMTP set in Settings (or server SMTP environment values).",
            "Client portal is read-only: timesheets and invoices only.",
        ]
        c.setFillColor(INK)
        c.setFont("Helvetica", 7.5)
        ty = top - 24
        for tip in tips:
            if ty < BOTTOM + 10:
                break
            c.drawString(LEFT + 8, ty, "• " + tip)
            ty -= 11
        self.y = BOTTOM

    def box(self, x, y, w, h, label, *, gold=False, mute=False, size=6.8):
        c = self.c
        fill = GOLD_FILL if gold else (PAPER if mute else GREEN_FILL)
        stroke = GOLD_DARK if gold else (LINE if mute else GREEN)
        c.setFillColor(fill)
        c.setStrokeColor(stroke)
        c.setLineWidth(0.9)
        c.roundRect(x, y - h, w, h, 3.5, fill=1, stroke=1)
        c.setFillColor(INK)
        c.setFont("Helvetica-Bold", size)
        lines = label.split("\n")
        total = len(lines) * (size + 1.1)
        ty = y - h / 2 + total / 2 - size
        for line in lines:
            c.drawCentredString(x + w / 2, ty, line)
            ty -= size + 1.1

    def diamond(self, cx, cy, s, label):
        c = self.c
        c.setFillColor(GOLD_FILL)
        c.setStrokeColor(GOLD_DARK)
        p = c.beginPath()
        p.moveTo(cx, cy + s)
        p.lineTo(cx + s, cy)
        p.lineTo(cx, cy - s)
        p.lineTo(cx - s, cy)
        p.close()
        c.drawPath(p, fill=1, stroke=1)
        c.setFillColor(INK)
        c.setFont("Helvetica-Bold", 5.8)
        lines = label.split("\n")
        ty = cy + (len(lines) - 1) * 3.2
        for line in lines:
            c.drawCentredString(cx, ty, line)
            ty -= 6.5

    def arrow(self, x1, y1, x2, y2, label=""):
        c = self.c
        c.setStrokeColor(GREEN)
        c.setFillColor(GREEN)
        c.setLineWidth(1)
        c.line(x1, y1, x2, y2)
        ang = math.atan2(y2 - y1, x2 - x1)
        ah = 4
        p = c.beginPath()
        p.moveTo(x2, y2)
        p.lineTo(x2 - ah * math.cos(ang - 0.4), y2 - ah * math.sin(ang - 0.4))
        p.lineTo(x2 - ah * math.cos(ang + 0.4), y2 - ah * math.sin(ang + 0.4))
        p.close()
        c.drawPath(p, fill=1, stroke=0)
        if label:
            c.setFillColor(MUTED)
            c.setFont("Helvetica-Bold", 5.5)
            c.drawCentredString((x1 + x2) / 2, (y1 + y2) / 2 + 2.5, label)

    def panel(self, height):
        self.need(height)
        top = self.y
        self.c.setFillColor(CARD)
        self.c.setStrokeColor(LINE)
        self.c.setLineWidth(0.7)
        self.c.roundRect(LEFT, top - height, CW, height, 5, fill=1, stroke=1)
        self.c.setFillColor(GOLD)
        self.c.rect(LEFT, top - height, 2, height, fill=1, stroke=0)
        return top

    def tabs(self, rows, name_ratio=0.26):
        nw = CW * name_ratio
        ew = CW - nw - 10
        for i, (name, expl) in enumerate(rows):
            np = Paragraph(name, PN)
            ep = Paragraph(expl, PT)
            _, nh = np.wrap(nw - 4, 120)
            _, eh = ep.wrap(ew - 2, 120)
            rh = max(nh, eh) + 6
            self.need(rh)
            if i % 2 == 0:
                self.c.setFillColor(PAPER)
                self.c.rect(LEFT, self.y - rh, CW, rh, fill=1, stroke=0)
            np.drawOn(self.c, LEFT + 3, self.y - 3 - nh)
            ep.drawOn(self.c, LEFT + nw + 6, self.y - 3 - eh)
            self.y -= rh

    def save(self):
        self.fill_rest_if_any()
        self.c.save()


# ─── Full workflow drawers ───

def wf_auth(g: G, x, y):
    m = y - 12
    g.box(x, y, 58, 24, "Open\n/hr/login", size=7)
    g.arrow(x + 58, m, x + 70, m)
    g.diamond(x + 90, m, 15, "Admin\nexists?")
    g.arrow(x + 105, m, x + 118, m, "No")
    g.box(x + 118, y, 72, 24, "Create first\nadmin", gold=True, size=7)
    g.arrow(x + 190, m, x + 202, m)
    g.box(x + 202, y, 72, 24, "Staff login\n(admin creates)", size=7)
    g.arrow(x + 90, m - 15, x + 90, m - 28, "Yes")
    g.box(x + 48, y - 44, 84, 18, "Normal staff sign-in", size=6.5)
    g.box(x + 295, y, 65, 24, "Forgot\npassword", mute=True, size=7)
    g.arrow(x + 360, m, x + 372, m)
    g.diamond(x + 392, m, 15, "SMTP?")
    g.arrow(x + 407, m, x + 420, m, "Yes")
    g.box(x + 420, y, 55, 24, "Email\ncode", gold=True, size=7)
    g.arrow(x + 392, m - 15, x + 392, m - 28, "No")
    g.box(x + 340, y - 44, 100, 18, "Settings → SMTP", mute=True, size=6.5)


def wf_hire(g: G, x, y):
    m = y - 12
    steps = [(52, "Vacancy", True), (52, "Publish\nWP", False), (52, "Apply\n+CV", True), (48, "Sync", False)]
    cx = x
    for i, (bw, lab, gold) in enumerate(steps):
        g.box(cx, y, bw, 24, lab, gold=gold, size=7)
        if i < len(steps) - 1:
            g.arrow(cx + bw, m, cx + bw + 10, m)
            cx += bw + 10
        else:
            cx += bw
    g.arrow(cx, m, cx + 12, m)
    g.diamond(cx + 30, m, 15, "CV\nOK?")
    g.arrow(cx + 45, m, cx + 58, m, "Yes")
    g.box(cx + 58, y, 68, 24, "Candidate\n+ CV", size=7)
    g.arrow(cx + 30, m - 15, cx + 30, m - 28, "No")
    g.box(cx - 5, y - 44, 88, 16, "Warn · fix bridge", mute=True, size=6.5)
    y2 = y - 70
    m2 = y2 - 11
    g.box(x, y2, 52, 22, "Screen", size=7)
    g.arrow(x + 52, m2, x + 64, m2)
    g.diamond(x + 84, m2, 15, "Hire?")
    g.arrow(x + 99, m2, x + 112, m2, "Yes")
    g.box(x + 112, y2, 70, 22, "Convert\nworker", gold=True, size=7)
    g.arrow(x + 182, m2, x + 194, m2)
    g.box(x + 194, y2, 78, 22, "Onboard +\nlogin", size=7)
    g.arrow(x + 84, m2 - 15, x + 84, m2 - 28, "No")
    g.box(x + 40, y2 - 42, 90, 16, "Hold / Reject", mute=True, size=6.5)
    g.box(x + 300, y2, 145, 42, "Also:\n• Manual worker (no WP)\n• WP deleted → Sync prunes", mute=True, size=6.5)


def wf_client(g: G, x, y):
    m = y - 12
    g.box(x, y, 48, 24, "Client", size=7)
    g.arrow(x + 48, m, x + 60, m)
    g.diamond(x + 78, m, 15, "KYC?")
    g.arrow(x + 93, m, x + 106, m, "Yes")
    g.box(x + 106, y, 58, 24, "Site+\nGPS", gold=True, size=7)
    g.arrow(x + 164, m, x + 176, m)
    g.box(x + 176, y, 52, 24, "Contract", size=7)
    g.arrow(x + 228, m, x + 240, m)
    g.diamond(x + 258, m, 15, "Rates?")
    g.arrow(x + 273, m, x + 286, m, "Yes")
    g.box(x + 286, y, 52, 24, "Job\norder", size=7)
    g.arrow(x + 78, m - 15, x + 78, m - 28, "No")
    g.box(x + 30, y - 44, 95, 16, "Upload licence/TRN", mute=True, size=6.5)
    g.arrow(x + 258, m - 15, x + 258, m - 28, "No")
    g.box(x + 210, y - 44, 95, 16, "Add rates first", mute=True, size=6.5)
    g.diamond(x + 380, m, 15, "Credit\nstop?")
    g.arrow(x + 395, m, x + 408, m, "Yes")
    g.box(x + 408, y, 58, 24, "Block\nassign", gold=True, size=7)
    g.arrow(x + 380, m - 15, x + 380, m - 28, "No")
    g.box(x + 335, y - 44, 95, 16, "Place labour OK", size=6.5)


def wf_ops(g: G, x, y):
    m = y - 12
    g.box(x, y, 55, 24, "Assign\nshift", size=7)
    g.arrow(x + 55, m, x + 67, m)
    g.diamond(x + 86, m, 15, "Accept?")
    g.arrow(x + 101, m, x + 114, m, "Yes")
    g.box(x + 114, y, 55, 24, "Shift\nactive", gold=True, size=7)
    g.arrow(x + 86, m - 15, x + 86, m - 28, "No")
    g.box(x + 42, y - 44, 88, 16, "Stays pending", mute=True, size=6.5)
    g.box(x + 190, y, 55, 24, "Clock\ntry", size=7)
    g.arrow(x + 245, m, x + 257, m)
    g.diamond(x + 278, m, 15, "Shift\nday?")
    g.arrow(x + 293, m, x + 306, m, "Yes")
    g.diamond(x + 330, m, 15, "Site\nGPS?")
    g.arrow(x + 345, m, x + 358, m, "Yes")
    g.box(x + 358, y, 55, 24, "Punch\nOK", gold=True, size=7)
    g.arrow(x + 278, m - 15, x + 278, m - 28, "No")
    g.box(x + 230, y - 44, 95, 16, "Block — no shift", mute=True, size=6.5)
    g.arrow(x + 330, m - 15, x + 330, m - 28, "No")
    g.box(x + 300, y - 44, 100, 16, "Wrong location", mute=True, size=6.5)
    y2 = y - 72
    m2 = y2 - 12
    g.diamond(x + 90, m2, 15, "Late?")
    g.arrow(x + 105, m2, x + 118, m2, "Yes")
    g.box(x + 118, y2, 72, 24, "Exception\nqueue", gold=True, size=7)
    g.arrow(x + 190, m2, x + 202, m2)
    g.diamond(x + 222, m2, 15, "HR\nOK?")
    g.arrow(x + 237, m2, x + 250, m2, "Yes")
    g.box(x + 250, y2, 58, 24, "Accept\npunch", size=7)
    g.arrow(x + 222, m2 - 15, x + 222, m2 - 28, "No")
    g.box(x + 180, y2 - 44, 85, 16, "Reject punch", mute=True, size=6.5)
    g.arrow(x + 90, m2 - 15, x + 90, m2 - 28, "No")
    g.box(x + 45, y2 - 44, 90, 16, "On time → normal", size=6.5)


def wf_money(g: G, x, y):
    m = y - 12
    g.box(x, y, 58, 24, "Approve\nTS", size=7)
    g.arrow(x + 58, m, x + 70, m)
    g.diamond(x + 90, m, 15, "Lock?")
    g.arrow(x + 105, m, x + 118, m, "Yes")
    g.box(x + 118, y, 58, 24, "Locked\nhours", gold=True, size=7)
    g.arrow(x + 176, m, x + 188, m)
    g.diamond(x + 210, m, 15, "Own/\nSupp?")
    g.arrow(x + 225, m, x + 238, m)
    g.box(x + 238, y, 52, 24, "Payroll", size=7)
    g.arrow(x + 290, m, x + 302, m)
    g.box(x + 302, y, 52, 24, "Payslip", size=7)
    g.arrow(x + 210, m - 15, x + 210, m - 28)
    g.box(x + 155, y - 44, 115, 16, "Advances? Cap % wage", mute=True, size=6.5)
    y2 = y - 72
    m2 = y2 - 12
    g.box(x, y2, 58, 24, "Invoice\ndraft", size=7)
    g.arrow(x + 58, m2, x + 70, m2)
    g.diamond(x + 90, m2, 15, "Rates?")
    g.arrow(x + 105, m2, x + 118, m2, "Yes")
    g.diamond(x + 142, m2, 15, "≤14d?")
    g.arrow(x + 157, m2, x + 170, m2, "Yes")
    g.diamond(x + 196, m2, 16, "≠ rate\neditor?")
    g.arrow(x + 212, m2, x + 226, m2, "Yes")
    g.box(x + 226, y2, 48, 24, "Final", size=7)
    g.arrow(x + 274, m2, x + 286, m2)
    g.box(x + 286, y2, 58, 24, "Client\nAR", gold=True, size=7)
    g.arrow(x + 90, m2 - 15, x + 90, m2 - 28, "No")
    g.box(x + 40, y2 - 44, 100, 16, "Exclude / warn", mute=True, size=6.5)
    g.arrow(x + 142, m2 - 15, x + 142, m2 - 28, "No")
    g.box(x + 105, y2 - 44, 95, 16, "Confirm late", mute=True, size=6.5)
    g.arrow(x + 196, m2 - 15, x + 196, m2 - 28, "No")
    g.box(x + 165, y2 - 44, 100, 16, "Other approver", mute=True, size=6.5)


def wf_sync(g: G, x, y):
    m = y - 11
    g.box(x, y, 50, 22, "WP apply", size=7)
    g.arrow(x + 50, m, x + 62, m)
    g.box(x + 62, y, 45, 22, "Bridge", size=7)
    g.arrow(x + 107, m, x + 118, m)
    g.diamond(x + 138, m, 14, "On\nWP?")
    g.arrow(x + 152, m, x + 164, m, "Yes")
    g.box(x + 164, y, 65, 22, "Upsert+CV", gold=True, size=7)
    g.arrow(x + 138, m - 14, x + 138, m - 26, "No")
    g.box(x + 95, y - 40, 90, 15, "Prune from HR", mute=True, size=6.5)
    lx = x + 260
    g.box(lx, y, 52, 22, "Letter", size=7)
    g.arrow(lx + 52, m, lx + 64, m)
    g.diamond(lx + 82, m, 14, "OK?")
    g.arrow(lx + 96, m, lx + 108, m, "Yes")
    g.box(lx + 108, y, 55, 22, "PDF issue", gold=True, size=7)
    g.arrow(lx + 82, m - 14, lx + 82, m - 26, "No")
    g.box(lx + 50, y - 40, 70, 15, "Decline", mute=True, size=6.5)
    y2 = y - 66
    m2 = y2 - 11
    g.box(x, y2, 50, 22, "Leave", size=7)
    g.arrow(x + 50, m2, x + 62, m2)
    g.diamond(x + 80, m2, 14, "OK?")
    g.arrow(x + 94, m2, x + 106, m2, "Yes")
    g.box(x + 106, y2, 65, 22, "Calendar", gold=True, size=7)
    g.arrow(x + 80, m2 - 14, x + 80, m2 - 26, "No")
    g.box(x + 40, y2 - 40, 75, 15, "Rejected", mute=True, size=6.5)
    g.box(x + 220, y2, 62, 22, "Client login", size=7)
    g.arrow(x + 282, m2, x + 294, m2)
    g.box(x + 294, y2, 50, 22, "View TS", size=7)
    g.arrow(x + 344, m2, x + 356, m2)
    g.box(x + 356, y2, 65, 22, "View invoice", gold=True, size=7)


def wf_spine(g: G, x, y, w):
    labs = [("Hire", True), ("Worker", False), ("Client", True), ("Shift", False),
            ("Clock", True), ("Hours", False), ("Pay", True), ("Invoice", False)]
    bw = (w - 7 * 6) / 8
    for i, (lab, gold) in enumerate(labs):
        bx = x + i * (bw + 6)
        g.box(bx, y, bw, 20, lab, gold=gold, size=7)
        if i < len(labs) - 1:
            g.arrow(bx + bw, y - 10, bx + bw + 6, y - 10)


def main():
    global OUT
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    try:
        if OUT.exists():
            with open(OUT, "a"):
                pass
    except PermissionError:
        OUT = OUT_DIR / "EGBE-HR-System-Flows-new.pdf"

    g = G()

    # ── PAGE 1: intro + portals + auth flow + start people tabs ──
    g.band("1 · What EGBE HR is (easy words)")
    g.para(
        "EGBE HR is one system with <b>three doors</b>. Office staff run hiring, shifts, attendance, pay and billing. "
        "Workers clock in and see their own hours and pay. Clients only view timesheets and invoices. "
        "The line of work is: <b>find people → put them on a site → they work → check hours → pay workers → bill the client</b>. "
        "If something is missing (no rate, wrong GPS, no admin), that step stops until you fix it."
    )
    g.sub("The three doors")
    g.tabs([
        ("Office · /hr/login", "Main control panel for HR, ops, payroll, admin — all menus live here."),
        ("Worker · /me/login", "Employees / supplied workers: clock, shifts, hours, pay, docs, letters, news."),
        ("Client · /client/login", "Customers: read-only timesheets and invoices. They cannot change HR data."),
    ], 0.30)
    g.gap(3)
    g.sub("Sign-in workflow (if / then)")
    g.para("If no admin exists → create the first one. After that only Staff menu creates office users. Password reset needs SMTP.", PM)
    top = g.panel(56)
    wf_auth(g, LEFT + 8, top - 6)
    g.y = top - 58

    g.band("2 · Office tabs — People")
    g.para("These screens are about the people who work for you (or through you).")
    g.tabs([
        ("Home", "Dashboard: counts and what needs attention today."),
        ("Workers", "Master list. Open a profile for ID, visa, pay, documents, and worker login."),
        ("Attendance", "Month punches. Late/odd punches wait in an exception list to accept or reject."),
        ("Payslips", "Pay slips after payroll is ready."),
        ("Onboarding", "New workers still missing papers or setup."),
        ("Candidates", "Applicants from website or manual entry. Sync, CV, stages, convert to worker."),
        ("Vacancies", "Job ads you publish (can show on the website when connected)."),
    ])

    # ── PAGE 2: hire chart + clients + client chart ──
    g.new_page()
    g.band("Hiring workflow (full chart)")
    g.para(
        "Post a vacancy → person applies with CV → Sync pulls them in → screen → if good convert to worker; if not hold/reject. "
        "You can also add a worker by hand with no website step.",
        PM,
    )
    top = g.panel(125)
    wf_hire(g, LEFT + 8, top - 6)
    g.y = top - 128
    g.para(
        "<b>If</b> WP permanently deletes a candidate <b>then</b> Sync removes them from HR (unless already a worker). "
        "<b>If</b> CV download fails <b>then</b> profile may still sync but CV stays empty until fixed.",
        PM,
    )

    g.band("3 · Office tabs — Clients & sites")
    g.tabs([
        ("Clients", "Customer companies: legal name, contacts, KYC (licence/TRN), credit status."),
        ("Client requests", "Labour enquiries (often from website) — review and turn into work."),
        ("Sites", "Job locations with map pin + GPS fence. Clocking must be near the right site."),
        ("Contracts", "Commercial deal and sell rates — needed for clean client billing."),
        ("Job orders", "Headcount request for a client/site/period — the work order you fulfil."),
        ("Invoices", "Client bills from locked hours + rates. Draft → check rules → final."),
    ])
    g.gap(2)
    g.sub("Client readiness workflow")
    top = g.panel(58)
    wf_client(g, LEFT + 8, top - 6)
    g.y = top - 60

    # ── PAGE 3: ops tabs + ops chart ──
    g.new_page()
    g.band("4 · Office tabs — Operations")
    g.tabs([
        ("Shifts", "Shift templates / records used when planning work."),
        ("Board (Roster)", "Place workers on sites and days. Workers may need to accept a shift."),
        ("Timesheets", "Hours from attendance. Draft → approve → <b>lock</b> before pay/invoice."),
        ("Leave", "Leave requests: approve onto calendar, or reject."),
    ])
    g.gap(2)
    g.band("Roster → clock → exceptions (full chart)")
    g.para(
        "Assign a shift; worker should accept. Clock needs that shift <b>today</b> and GPS at the <b>shift site</b>. "
        "Late punches (vs Settings sign-in time) go to the exception queue for accept/reject.",
        PM,
    )
    top = g.panel(130)
    wf_ops(g, LEFT + 8, top - 6)
    g.y = top - 133

    # ── PAGE 4: finance + money chart + workplace/admin ──
    g.new_page()
    g.band("5 · Office tabs — Finance")
    g.tabs([
        ("Finance · Own", "Own employees: advances/loans, expenses, deductions, payroll queue, ledgers."),
        ("Finance · Supplied", "Pay for supplied/outsourced workers by period."),
        ("Finance · Clients", "Client balances, payments received, AR."),
    ])
    g.gap(2)
    g.band("Hours → pay → client bill (full chart)")
    g.para(
        "Lock approved timesheets → payroll/payslips → invoice from rates. Advances respect the wage % cap. "
        "Invoice needs rates, ≤14-day rule (or confirm late), and an approver who did not edit the rate.",
        PM,
    )
    top = g.panel(130)
    wf_money(g, LEFT + 8, top - 6)
    g.y = top - 133

    g.band("6 · Workplace & Admin tabs")
    g.tabs([
        ("Requests", "General worker requests waiting for office action."),
        ("Letters", "Letter requests (NOC, salary certificate…). Approve → issue PDF."),
        ("Announcements", "News workers see in their app."),
        ("Reports", "Attendance, roster, and money reports (by access rights)."),
        ("Settings", "Company details on PDFs, sign-in window, payroll numbers, <b>SMTP email</b>."),
        ("System guide", "In-app help with charts."),
        ("Audit", "History of who changed what."),
        ("Staff", "Create office logins and roles. Admin only."),
    ])

    # ── PAGE 5: worker + client tabs + sync chart + spine ──
    g.new_page()
    g.band("7 · Worker app tabs (/me)")
    g.tabs([
        ("Home", "Today’s status: shift, clock state, shortcuts."),
        ("Clock", "Face + GPS punch. Needs today’s accepted shift at the correct site."),
        ("Shifts", "Assigned shifts; accept pending ones here."),
        ("Attendance", "Personal month of punches."),
        ("Hours / Timesheets", "Own timesheet lines for the period."),
        ("Pay", "Pay info, related requests, payslip access."),
        ("Profile", "Personal details the worker can view/update as allowed."),
        ("Account", "Password and login settings."),
        ("Documents", "Uploaded documents."),
        ("Letters", "Request letters and download issued PDFs."),
        ("News", "Company announcements."),
    ])
    g.gap(3)
    g.band("8 · Client portal tabs (/client)")
    g.tabs([
        ("Home", "Simple landing for the client user."),
        ("Timesheets", "Read-only labour hours for their jobs/sites."),
        ("Invoices", "Read-only bills issued to them."),
    ])
    g.gap(3)
    g.band("Website sync · letters · leave · client view")
    top = g.panel(118)
    wf_sync(g, LEFT + 8, top - 6)
    g.y = top - 121

    g.band("Whole story (one chain)")
    g.para("Hire → worker → client/site/rates → shift → clock → lock hours → pay → invoice.")
    g.need(28)
    wf_spine(g, LEFT, g.y, CW)
    g.y -= 28

    g.save()
    print(f"Wrote {OUT} ({g.page} pages)")


if __name__ == "__main__":
    main()
