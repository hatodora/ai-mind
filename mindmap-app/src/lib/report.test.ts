import { FirebaseError } from "firebase/app";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Firestore との境界だけ差し替える（実際の書き込みはルールのテストで担保している）
const setDocMock = vi.fn();
const getDocMock = vi.fn();
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join("/") }),
  setDoc: (ref: unknown, data: unknown) => setDocMock(ref, data),
  getDoc: (ref: unknown) => getDocMock(ref),
}));
vi.mock("./firebase", () => ({ firebaseDb: () => ({}) }));

import {
  REASON_LABEL,
  REPORT_DETAIL_MAX,
  REPORT_REASONS,
  buildReport,
  reportDocId,
  submitReport,
} from "./report";

describe("reportDocId", () => {
  it("投稿は uid__postId__post", () => {
    expect(reportDocId("u1", { kind: "post", postId: "p1" })).toBe(
      "u1__p1__post",
    );
  });

  it("コメントは uid__postId__commentId", () => {
    expect(
      reportDocId("u1", { kind: "comment", postId: "p1", commentId: "c1" }),
    ).toBe("u1__p1__c1");
  });
});

describe("buildReport", () => {
  const post = { kind: "post", postId: "p1" } as const;

  it("投稿の通報は commentId を持たず、空の detail もキーごと持たない", () => {
    const r = buildReport("u1", post, "spam", "", 1000);
    expect(r).toEqual({
      id: "u1__p1__post",
      targetType: "post",
      postId: "p1",
      reporterUid: "u1",
      reason: "spam",
      status: "new",
      createdAt: 1000,
    });
    expect("commentId" in r).toBe(false);
    expect("detail" in r).toBe(false);
  });

  it("空白だけの detail も無いものとして扱う", () => {
    expect("detail" in buildReport("u1", post, "other", " \n ", 1)).toBe(false);
  });

  it("コメントの通報は commentId を持つ", () => {
    const r = buildReport(
      "u1",
      { kind: "comment", postId: "p1", commentId: "c1" },
      "harassment",
      "ひどい言葉",
      1,
    );
    expect(r.id).toBe("u1__p1__c1");
    expect(r.targetType).toBe("comment");
    expect(r.commentId).toBe("c1");
    expect(r.detail).toBe("ひどい言葉");
  });

  it("detail は前後の空白を落とし、500 文字で切る", () => {
    const r = buildReport("u1", post, "other", `  ${"あ".repeat(600)}  `, 1);
    expect(REPORT_DETAIL_MAX).toBe(500);
    expect(r.detail).toBe("あ".repeat(500));
  });

  it("切り口がサロゲートペアの途中でも、壊れた文字を残さない", () => {
    // 499 文字 + 絵文字（UTF-16 で 2 つ分）。500 で切ると片割れだけが残る
    const r = buildReport("u1", post, "other", `${"a".repeat(499)}😀`, 1);
    expect(r.detail).toBe("a".repeat(499));
    expect(r.detail!.length).toBeLessThanOrEqual(REPORT_DETAIL_MAX);
  });
});

describe("REASON_LABEL", () => {
  it("すべての理由に日本語のラベルがある", () => {
    for (const reason of REPORT_REASONS) {
      expect(REASON_LABEL[reason].length).toBeGreaterThan(0);
    }
  });
});

describe("submitReport", () => {
  const report = buildReport("u1", { kind: "post", postId: "p1" }, "spam", "", 1);

  beforeEach(() => {
    // 戻り値を返さない（mock を返すと vitest が後始末として呼び出してしまう）
    setDocMock.mockReset();
    getDocMock.mockReset();
  });

  it("書き込めたら sent を返し、reports/{id} に保存する", async () => {
    setDocMock.mockResolvedValue(undefined);
    await expect(submitReport(report)).resolves.toBe("sent");
    expect(setDocMock).toHaveBeenCalledWith({ path: "reports/u1__p1__post" }, report);
  });

  it("拒否され、かつ自分の通報がすでにあるなら duplicate を返す", async () => {
    setDocMock.mockRejectedValue(new FirebaseError("permission-denied", "x"));
    getDocMock.mockResolvedValue({ exists: () => true });
    await expect(submitReport(report)).resolves.toBe("duplicate");
    expect(getDocMock).toHaveBeenCalledWith({ path: "reports/u1__p1__post" });
  });

  it("拒否されたが通報が無いなら、通報済みと言わずエラーにする（ルール未反映・検証切れなど）", async () => {
    setDocMock.mockRejectedValue(new FirebaseError("permission-denied", "x"));
    getDocMock.mockResolvedValue({ exists: () => false });
    await expect(submitReport(report)).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("確認の読み取りまで失敗したら、元のエラーを投げる", async () => {
    setDocMock.mockRejectedValue(new FirebaseError("permission-denied", "x"));
    getDocMock.mockRejectedValue(new FirebaseError("permission-denied", "y"));
    await expect(submitReport(report)).rejects.toMatchObject({
      code: "permission-denied",
      message: "x",
    });
  });

  it("それ以外のエラーはそのまま投げる（通報済みと誤表示しない）", async () => {
    setDocMock.mockRejectedValue(new FirebaseError("unavailable", "offline"));
    await expect(submitReport(report)).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(getDocMock).not.toHaveBeenCalled();
  });
});
