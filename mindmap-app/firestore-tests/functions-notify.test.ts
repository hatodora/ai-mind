/**
 * 管理者へのメール通知（functions/src/notify.ts）のテスト。
 *
 * メールは実際には送らない（send を差し替える）ので、エミュレータは不要。
 * ただし functions/src を import するため、tsc / next build の対象からは
 * tsconfig.json の exclude で外してある（CI は functions/node_modules 無しで型検査する）。
 *   npx vitest run --config vitest.rules.config.ts firestore-tests/functions-notify.test.ts
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MailMessage } from "../functions/src/mail";
import {
  inquiryNotifyMail,
  notifyInquiry,
  notifyReport,
  reportNotifyMail,
} from "../functions/src/notify";

const ADMIN = "admin@example.com";
const SITE = "https://site.example.com";

beforeEach(() => {
  vi.stubEnv("ADMIN_NOTIFY_EMAIL", undefined);
  vi.stubEnv("SITE_URL", undefined);
});

describe("inquiryNotifyMail", () => {
  const inq = { id: "i1", category: "bug", message: "本文" };

  it("件名に管理用の接頭辞が付き、カテゴリと ID が本文に入る", () => {
    const m = inquiryNotifyMail(ADMIN, inq);
    expect(m.to).toBe(ADMIN);
    expect(m.subject.startsWith("【思索 / Mindmap 管理】")).toBe(true);
    expect(m.text).toContain("bug");
    expect(m.text).toContain("i1");
    expect(m.html).toContain("i1");
  });

  it("本文の HTML は生の <script> を含まず、エスケープされる", () => {
    const m = inquiryNotifyMail(ADMIN, {
      ...inq,
      message: `<script>alert("x")</script> & 'q'`,
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("&amp;");
    expect(m.html).toContain("&quot;");
    expect(m.html).toContain("&#39;");
  });

  it("本文は冒頭 100 文字だけで、末尾に … が付く（text / html とも）", () => {
    const m = inquiryNotifyMail(ADMIN, { ...inq, message: "a".repeat(150) });
    for (const body of [m.text, m.html]) {
      expect(body).toContain(`${"a".repeat(100)}…`);
      expect(body).not.toContain("a".repeat(101));
    }
  });

  it("100 文字ちょうどなら … を付けない", () => {
    const m = inquiryNotifyMail(ADMIN, { ...inq, message: "a".repeat(100) });
    expect(m.text).toContain("a".repeat(100));
    expect(m.text).not.toContain("…");
  });

  it("切り口が絵文字の途中でも、壊れた文字を作らない", () => {
    const m = inquiryNotifyMail(ADMIN, {
      ...inq,
      message: `${"a".repeat(99)}😀${"b".repeat(10)}`,
    });
    expect(m.text).toContain(`${"a".repeat(99)}😀…`);
  });

  it("件名に改行が混ざらない（ヘッダ注入の防止）", () => {
    const m = inquiryNotifyMail(ADMIN, { ...inq, category: "bug\r\nBcc: x@y" });
    expect(m.subject).not.toMatch(/[\r\n]/);
  });
});

describe("reportNotifyMail", () => {
  const rep = {
    id: "u1__p1__post",
    targetType: "post",
    postId: "p1",
    reason: "spam",
  };

  it("対象の投稿ページへのリンクが text / html に入る", () => {
    const m = reportNotifyMail(ADMIN, rep, SITE);
    expect(m.subject.startsWith("【思索 / Mindmap 管理】")).toBe(true);
    expect(m.text).toContain(`${SITE}/community/p1`);
    expect(m.html).toContain(`${SITE}/community/p1`);
    expect(m.text).toContain("spam");
  });

  it("コメントの通報ではコメント ID も載せる", () => {
    const m = reportNotifyMail(
      ADMIN,
      { ...rep, targetType: "comment", commentId: "c9" },
      SITE,
    );
    expect(m.text).toContain("c9");
  });

  it("詳細は冒頭 100 文字だけで、HTML はエスケープされる", () => {
    const m = reportNotifyMail(
      ADMIN,
      { ...rep, detail: `<b>${"x".repeat(200)}` },
      SITE,
    );
    expect(m.html).not.toContain("<b>");
    expect(m.html).toContain("&lt;b&gt;");
    expect(m.text).not.toContain("x".repeat(100));
    expect(m.text).toContain("…");
  });

  it("postId に HTML が入っていても、リンクが壊れない", () => {
    const m = reportNotifyMail(ADMIN, { ...rep, postId: `"><script>x</script>` }, SITE);
    expect(m.html).not.toContain("<script>");
  });
});

describe("notifyInquiry", () => {
  const data = {
    id: "i1",
    category: "bug",
    email: "secret@example.com",
    message: "助けて",
    submittedByUid: "u1",
  };

  it("通知先が未設定なら送らず、例外も出さない", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {});
    await expect(notifyInquiry(data, send, undefined)).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it("通知先があれば 1 通送る。送信者のメールアドレスは載せない", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {});
    await notifyInquiry(data, send, ADMIN);
    expect(send).toHaveBeenCalledTimes(1);
    const m = send.mock.calls[0][0];
    expect(m.to).toBe(ADMIN);
    expect(m.text).not.toContain("secret@example.com");
    expect(m.html).not.toContain("secret@example.com");
  });

  it("環境変数 ADMIN_NOTIFY_EMAIL を既定の通知先として使う", async () => {
    vi.stubEnv("ADMIN_NOTIFY_EMAIL", ADMIN);
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {});
    await notifyInquiry(data, send);
    expect(send.mock.calls[0][0].to).toBe(ADMIN);
  });

  it("送信が失敗しても例外にしない（再試行の連鎖を起こさない）", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {
      throw new Error("resend down");
    });
    await expect(notifyInquiry(data, send, ADMIN)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("データが無くても例外にしない", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {});
    await expect(notifyInquiry(undefined, send, ADMIN)).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it("フィールドが欠けていても例外にしない", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {});
    await expect(notifyInquiry({}, send, ADMIN)).resolves.toBeUndefined();
  });
});

describe("notifyReport", () => {
  const data = {
    id: "u1__p1__post",
    targetType: "post",
    postId: "p1",
    reporterUid: "u1",
    reason: "harassment",
  };

  it("通知先が未設定なら送らず、例外も出さない", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {});
    await expect(notifyReport(data, send, undefined, SITE)).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it("投稿ページへのリンク付きで 1 通送る。通報者の UID は載せない", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {});
    await notifyReport(data, send, ADMIN, SITE);
    expect(send).toHaveBeenCalledTimes(1);
    const m = send.mock.calls[0][0];
    expect(m.text).toContain(`${SITE}/community/p1`);
    expect(m.text).not.toContain("reporterUid");
    expect(m.html).not.toContain(">u1<");
  });

  it("サイト URL は環境変数 SITE_URL、未設定なら本番の URL", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {});
    await notifyReport(data, send, ADMIN);
    expect(send.mock.calls[0][0].text).toContain(
      "https://human-with-ai-mindmap.netlify.app/community/p1",
    );
    vi.stubEnv("SITE_URL", "https://example.org/");
    await notifyReport(data, send, ADMIN);
    expect(send.mock.calls[1][0].text).toContain("https://example.org/community/p1");
    expect(send.mock.calls[1][0].text).not.toContain("org//community");
  });

  it("送信が失敗しても例外にしない", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {
      throw new Error("resend down");
    });
    await expect(notifyReport(data, send, ADMIN, SITE)).resolves.toBeUndefined();
  });

  it("データが無くても例外にしない", async () => {
    const send = vi.fn<(m: MailMessage) => Promise<void>>(async () => {});
    await expect(notifyReport(undefined, send, ADMIN, SITE)).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });
});
