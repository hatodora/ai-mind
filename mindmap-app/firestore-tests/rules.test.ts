/**
 * Firestore セキュリティルール（firestore.rules）のユニットテスト（REL-07）。
 *
 * Firestore エミュレータが必要なため、ローカルでJavaが無い環境では実行できない。
 * CI（REL-08）で `firebase emulators:exec --only firestore "npm run test:rules"`
 * として実行する前提で書いている。
 *
 * ローカルで実行する場合:
 *   npm run test:rules
 * （事前に `firebase emulators:start --only firestore` を別ターミナルで起動しておくか、
 *   firebase-tools を使って emulators:exec でラップすること）
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

const PROJECT_ID = "mindmap-rules-test";

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(__dirname, "../firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

const now = () => Date.now();

function verifiedCtx(uid: string, extra: Record<string, unknown> = {}) {
  return testEnv.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    email_verified: true,
    ...extra,
  });
}

function unverifiedCtx(uid: string) {
  return testEnv.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    email_verified: false,
  });
}

function adminCtx(uid: string) {
  return testEnv.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    email_verified: true,
    admin: true,
  });
}

/** その年齢になる誕生日（今年の1月1日から age 年前）。UTC の「今日」で満 age 歳 */
function birthDateForAge(age: number): string {
  return `${new Date().getUTCFullYear() - age}-01-01`;
}

/** firestore.rules の ageOn() と同じ計算（UTC） */
function ageOf(birthDate: string): number {
  const [y, m, d] = birthDate.split("-").map(Number);
  const t = new Date();
  const passed =
    t.getUTCMonth() + 1 > m || (t.getUTCMonth() + 1 === m && t.getUTCDate() >= d);
  return t.getUTCFullYear() - y - (passed ? 0 : 1);
}

/**
 * 誕生日と年齢は食い違わせられない（ルールが照合する）ので、
 * どちらか片方だけ指定されたら、もう片方を合わせて作る。
 */
function validUserDoc(uid: string, overrides: Record<string, unknown> = {}) {
  const birthDate =
    (overrides.birthDate as string | undefined) ??
    birthDateForAge((overrides.age as number | undefined) ?? 20);
  const age = (overrides.age as number | undefined) ?? ageOf(birthDate);
  return {
    uid,
    email: `${uid}@example.com`,
    displayName: "テストユーザー",
    age,
    birthDate,
    role: "user",
    createdAt: now(),
    updatedAt: now(),
    ...overrides,
  };
}

/** 誕生日を持たない旧プロフィール（誕生日の入力が必須になる前に作られたもの） */
function legacyUserDoc(uid: string, age = 20) {
  const doc: Record<string, unknown> = validUserDoc(uid, { age });
  delete doc.birthDate;
  return doc;
}

// ---------- users/{uid} ----------
describe("users/{uid}", () => {
  it("未認証は読み書きできない", async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(db.doc("users/u1").set(validUserDoc("u1")));
    await assertFails(db.doc("users/u1").get());
  });

  it("本人は自分のプロフィールを作成できる", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertSucceeds(db.doc("users/u1").set(validUserDoc("u1")));
  });

  it("他人のプロフィールは作成できない", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertFails(db.doc("users/u2").set(validUserDoc("u2")));
  });

  it("メール未確認ユーザーは書き込めない", async () => {
    const db = unverifiedCtx("u1").firestore();
    await assertFails(db.doc("users/u1").set(validUserDoc("u1")));
  });

  it("authトークンと異なるemailは拒否される", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertFails(
      db.doc("users/u1").set(validUserDoc("u1", { email: "other@example.com" })),
    );
  });

  it("作成時に自分をadminへ昇格できない", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertFails(
      db.doc("users/u1").set(validUserDoc("u1", { role: "admin" })),
    );
  });

  it("更新時にroleを変更できない", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("users/u1").set(validUserDoc("u1"));
    });
    const db = verifiedCtx("u1").firestore();
    await assertFails(
      db.doc("users/u1").set(validUserDoc("u1", { role: "admin" })),
    );
  });

  it("誕生日は2回までしか自己変更できない", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc("users/u1")
        .set(
          validUserDoc("u1", { birthDate: "2000-01-01", birthDateEdits: 0 }),
        );
    });
    const db = verifiedCtx("u1").firestore();
    // 1回目の変更: 許可
    await assertSucceeds(
      db
        .doc("users/u1")
        .set(
          validUserDoc("u1", { birthDate: "2000-01-02", birthDateEdits: 1 }),
        ),
    );
    // 2回目の変更: 許可
    await assertSucceeds(
      db
        .doc("users/u1")
        .set(
          validUserDoc("u1", { birthDate: "2000-01-03", birthDateEdits: 2 }),
        ),
    );
    // 3回目の変更: 拒否
    await assertFails(
      db
        .doc("users/u1")
        .set(
          validUserDoc("u1", { birthDate: "2000-01-04", birthDateEdits: 3 }),
        ),
    );
  });

  it("既存の誕生日を削除することはできない", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc("users/u1")
        .set(
          validUserDoc("u1", { birthDate: "2000-01-01", birthDateEdits: 0 }),
        );
    });
    const db = verifiedCtx("u1").firestore();
    await assertFails(db.doc("users/u1").set(validUserDoc("u1")));
  });

  it("管理者は他人のプロフィールを読み書きできる", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("users/u1").set(validUserDoc("u1"));
    });
    const db = adminCtx("admin1").firestore();
    await assertSucceeds(db.doc("users/u1").get());
    await assertSucceeds(
      db.doc("users/u1").set(validUserDoc("u1", { role: "admin" })),
    );
  });

  it("private サブコレクションはクライアントから完全に遮断される", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertFails(db.doc("users/u1/private/usage").get());
    await assertFails(
      db.doc("users/u1/private/usage").set({ hourCount: 1 }),
    );
  });
});

// ---------- maps/{mapId} ----------
describe("maps/{mapId}", () => {
  function validMapDoc(mapId: string, ownerId: string, overrides = {}) {
    return {
      id: mapId,
      theme: "テーマ",
      nodes: [],
      edges: [],
      currentTurn: "user",
      turnCount: 0,
      aiGauge: 0,
      ownerId,
      visibility: "private",
      sharedWith: {},
      createdAt: now(),
      updatedAt: now(),
      ...overrides,
    };
  }

  it("所有者はマップを作成できる", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertSucceeds(db.doc("maps/m1").set(validMapDoc("m1", "u1")));
  });

  it("ownerIdが自分と異なると作成できない", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertFails(db.doc("maps/m1").set(validMapDoc("m1", "u2")));
  });

  it("privateマップは他人から読めない", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("maps/m1").set(validMapDoc("m1", "u1"));
    });
    const db = verifiedCtx("u2").firestore();
    await assertFails(db.doc("maps/m1").get());
  });

  it("publicマップは他の検証済みユーザーが読める", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc("maps/m1")
        .set(validMapDoc("m1", "u1", { visibility: "public" }));
    });
    const db = verifiedCtx("u2").firestore();
    await assertSucceeds(db.doc("maps/m1").get());
  });

  it("共有editorはノードを編集できるがownerId等は変更できない", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc("maps/m1")
        .set(
          validMapDoc("m1", "u1", {
            visibility: "shared",
            sharedWith: { u2: "editor" },
          }),
        );
    });
    const db = verifiedCtx("u2").firestore();
    await assertSucceeds(
      db.doc("maps/m1").set(
        validMapDoc("m1", "u1", {
          visibility: "shared",
          sharedWith: { u2: "editor" },
          turnCount: 1,
        }),
      ),
    );
    await assertFails(
      db.doc("maps/m1").set(
        validMapDoc("m1", "u2", {
          visibility: "shared",
          sharedWith: { u2: "editor" },
        }),
      ),
    );
  });

  it("共有viewerは編集できない", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc("maps/m1")
        .set(
          validMapDoc("m1", "u1", {
            visibility: "shared",
            sharedWith: { u2: "viewer" },
          }),
        );
    });
    const db = verifiedCtx("u2").firestore();
    await assertFails(
      db.doc("maps/m1").set(
        validMapDoc("m1", "u1", {
          visibility: "shared",
          sharedWith: { u2: "viewer" },
          turnCount: 1,
        }),
      ),
    );
  });

  it("所有者以外は削除できない", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("maps/m1").set(validMapDoc("m1", "u1"));
    });
    const db = verifiedCtx("u2").firestore();
    await assertFails(db.doc("maps/m1").delete());
  });
});

// ---------- posts / comments ----------
describe("posts/{postId}", () => {
  function validPostDoc(postId: string, authorUid: string, overrides = {}) {
    return {
      id: postId,
      authorUid,
      authorName: null,
      theme: "テーマ",
      rootLabel: "ルート",
      nodes: [{ label: "ルート", role: "root" }],
      edges: [],
      commentCount: 0,
      createdAt: now(),
      ...overrides,
    };
  }

  async function seedProfile(uid: string, age: number) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`users/${uid}`).set(validUserDoc(uid, { age }));
    });
  }

  it("15歳以上は投稿できる", async () => {
    await seedProfile("u1", 20);
    const db = verifiedCtx("u1").firestore();
    await assertSucceeds(db.doc("posts/p1").set(validPostDoc("p1", "u1")));
  });

  it("15歳未満は投稿できない", async () => {
    await seedProfile("u1", 12);
    const db = verifiedCtx("u1").firestore();
    await assertFails(db.doc("posts/p1").set(validPostDoc("p1", "u1")));
  });

  it("authorNameは自分の表示名か匿名(null)のみ許可される", async () => {
    await seedProfile("u1", 20);
    const db = verifiedCtx("u1").firestore();
    await assertFails(
      db
        .doc("posts/p1")
        .set(validPostDoc("p1", "u1", { authorName: "なりすまし" })),
    );
  });

  it("投稿本体の更新はcommentCountの±1以外を拒否する", async () => {
    await seedProfile("u1", 20);
    // createdAt は呼ぶたびに変わるので、同じ投稿データを使い回す
    // （別の値で送ると «commentCount だけの更新» にならない）
    const post = validPostDoc("p1", "u1");
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("posts/p1").set(post);
    });
    const db = verifiedCtx("u1").firestore();
    await assertSucceeds(
      db.doc("posts/p1").set({ ...post, commentCount: 1 }, { merge: true }),
    );
    await assertFails(
      db.doc("posts/p1").set({ ...post, theme: "書き換え" }, { merge: true }),
    );
  });

  it("投稿者本人は削除できるが他人はできない", async () => {
    await seedProfile("u1", 20);
    await seedProfile("u2", 20);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("posts/p1").set(validPostDoc("p1", "u1"));
    });
    const other = verifiedCtx("u2").firestore();
    await assertFails(other.doc("posts/p1").delete());
    const owner = verifiedCtx("u1").firestore();
    await assertSucceeds(owner.doc("posts/p1").delete());
  });

  it("コメントは匿名でも本人IDは偽装できない", async () => {
    await seedProfile("u1", 20);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("posts/p1").set(validPostDoc("p1", "u1"));
    });
    const db = verifiedCtx("u1").firestore();
    await assertFails(
      db.doc("posts/p1/comments/c1").set({
        id: "c1",
        authorUid: "someone-else",
        authorName: null,
        text: "コメント",
        createdAt: now(),
      }),
    );
  });

  it("コメントは編集できない（管理者以外）", async () => {
    await seedProfile("u1", 20);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("posts/p1").set(validPostDoc("p1", "u1"));
      await ctx.firestore().doc("posts/p1/comments/c1").set({
        id: "c1",
        authorUid: "u1",
        authorName: null,
        text: "元のコメント",
        createdAt: now(),
      });
    });
    const db = verifiedCtx("u1").firestore();
    await assertFails(
      db.doc("posts/p1/comments/c1").set(
        { text: "改ざん" },
        { merge: true },
      ),
    );
  });

  it("投稿の作者は他人のコメントも削除できる（連鎖削除対応）", async () => {
    await seedProfile("u1", 20);
    await seedProfile("u2", 20);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("posts/p1").set(validPostDoc("p1", "u1"));
      await ctx.firestore().doc("posts/p1/comments/c1").set({
        id: "c1",
        authorUid: "u2",
        authorName: null,
        text: "他人のコメント",
        createdAt: now(),
      });
    });
    const db = verifiedCtx("u1").firestore();
    await assertSucceeds(db.doc("posts/p1/comments/c1").delete());
  });
});

// ---------- inquiries ----------
describe("inquiries/{id}", () => {
  function validInquiry(id: string, uid: string, overrides = {}) {
    return {
      id,
      category: "bug",
      email: `${uid}@example.com`,
      message: "問い合わせ内容",
      submittedByUid: uid,
      status: "new",
      createdAt: now(),
      updatedAt: now(),
      ...overrides,
    };
  }

  it("メール未確認でもログインしていれば送信できる", async () => {
    const db = unverifiedCtx("u1").firestore();
    await assertSucceeds(db.doc("inquiries/i1").set(validInquiry("i1", "u1")));
  });

  it("他人になりすまして送信できない", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertFails(
      db.doc("inquiries/i1").set(validInquiry("i1", "u2")),
    );
  });

  it("一般ユーザーは自分の問い合わせも読めない（管理者専用）", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("inquiries/i1").set(validInquiry("i1", "u1"));
    });
    const db = verifiedCtx("u1").firestore();
    await assertFails(db.doc("inquiries/i1").get());
  });

  it("管理者は問い合わせを読める", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("inquiries/i1").set(validInquiry("i1", "u1"));
    });
    const db = adminCtx("admin1").firestore();
    await assertSucceeds(db.doc("inquiries/i1").get());
  });
});

// ---------- reports ----------
describe("reports/{id}", () => {
  /** ドキュメント ID は `${uid}__${postId}__${post|commentId}`（再通報を ID の衝突で防ぐ） */
  function postReport(uid: string, postId: string, overrides = {}) {
    return {
      id: `${uid}__${postId}__post`,
      targetType: "post",
      postId,
      reporterUid: uid,
      reason: "spam",
      status: "new",
      createdAt: now(),
      ...overrides,
    };
  }
  function commentReport(
    uid: string,
    postId: string,
    commentId: string,
    overrides = {},
  ) {
    return {
      id: `${uid}__${postId}__${commentId}`,
      targetType: "comment",
      postId,
      commentId,
      reporterUid: uid,
      reason: "harassment",
      status: "new",
      createdAt: now(),
      ...overrides,
    };
  }
  const seedReport = async (r: { id: string }) => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`reports/${r.id}`).set(r);
    });
  };

  it("退会者の通報（deleted__…、通報者 ID なし）は管理者しか読めない", async () => {
    const deleted = {
      id: "deleted__abc",
      targetType: "post",
      postId: "p1",
      reason: "spam",
      status: "new",
      createdAt: now(),
      reporterDeletedAt: now(),
    };
    await seedReport(deleted);
    await assertFails(verifiedCtx("u1").firestore().doc("reports/deleted__abc").get());
    await assertFails(verifiedCtx("deleted").firestore().doc("reports/deleted__abc").get());
    await assertSucceeds(adminCtx("admin1").firestore().doc("reports/deleted__abc").get());
  });

  it("検証済みユーザーは投稿を通報できる", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = postReport("u1", "p1");
    await assertSucceeds(db.doc(`reports/${r.id}`).set(r));
  });

  it("検証済みユーザーはコメントを通報できる", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = commentReport("u1", "p1", "c1");
    await assertSucceeds(db.doc(`reports/${r.id}`).set(r));
  });

  it("詳細（任意）は 500 文字までなら付けられる", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = postReport("u1", "p1", { detail: "あ".repeat(500) });
    await assertSucceeds(db.doc(`reports/${r.id}`).set(r));
  });

  it("同じ対象への 2 回目の通報は作れない（上書きも不可）", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = postReport("u1", "p1");
    await assertSucceeds(db.doc(`reports/${r.id}`).set(r));
    await assertFails(db.doc(`reports/${r.id}`).set({ ...r, reason: "other" }));
  });

  it("別の対象なら続けて通報できる", async () => {
    const db = verifiedCtx("u1").firestore();
    const a = postReport("u1", "p1");
    const b = postReport("u1", "p2");
    await assertSucceeds(db.doc(`reports/${a.id}`).set(a));
    await assertSucceeds(db.doc(`reports/${b.id}`).set(b));
  });

  it("他人になりすまして通報できない", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = postReport("u2", "p1");
    await assertFails(db.doc(`reports/${r.id}`).set(r));
  });

  it("理由が列挙外なら作れない", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = postReport("u1", "p1", { reason: "boring" });
    await assertFails(db.doc(`reports/${r.id}`).set(r));
  });

  it("詳細が 501 文字なら作れない", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = postReport("u1", "p1", { detail: "あ".repeat(501) });
    await assertFails(db.doc(`reports/${r.id}`).set(r));
  });

  it("コメント通報で commentId が無ければ作れない", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = commentReport("u1", "p1", "c1");
    const { commentId: _omit, ...noComment } = r;
    void _omit;
    await assertFails(db.doc(`reports/${r.id}`).set(noComment));
  });

  it("id がドキュメント ID または規則と一致しなければ作れない", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = postReport("u1", "p1");
    // ドキュメント ID と d.id が違う
    await assertFails(db.doc("reports/other").set(r));
    // 規則どおりでない ID（別の postId を指す ID）で作って重複防止を回避する試み
    const evil = postReport("u1", "p1", { id: "u1__p1__post-2" });
    await assertFails(db.doc(`reports/${evil.id}`).set(evil));
  });

  it("status が new 以外なら作れない", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = postReport("u1", "p1", { status: "resolved" });
    await assertFails(db.doc(`reports/${r.id}`).set(r));
  });

  it("想定外のフィールドがあれば作れない", async () => {
    const db = verifiedCtx("u1").firestore();
    const r = postReport("u1", "p1", { extra: "x" });
    await assertFails(db.doc(`reports/${r.id}`).set(r));
  });

  it("メール未確認のユーザーは通報できない", async () => {
    const db = unverifiedCtx("u1").firestore();
    const r = postReport("u1", "p1");
    await assertFails(db.doc(`reports/${r.id}`).set(r));
  });

  it("未ログインでは通報できない", async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    const r = postReport("u1", "p1");
    await assertFails(db.doc(`reports/${r.id}`).set(r));
  });

  it("通報者は自分の通報だけ get できる（再通報かどうかの確認用）。存在しなくても取得できる", async () => {
    const r = postReport("u1", "p1");
    await seedReport(r);
    const db = verifiedCtx("u1").firestore();
    await assertSucceeds(db.doc(`reports/${r.id}`).get());
    // まだ通報していない対象は「無い」と分かる（権限エラーにならない）
    await assertSucceeds(db.doc("reports/u1__p2__post").get());
  });

  it("他人の通報は get できず、一覧もできない", async () => {
    const r = postReport("u1", "p1");
    await seedReport(r);
    const db = verifiedCtx("u2").firestore();
    await assertFails(db.doc(`reports/${r.id}`).get());
    await assertFails(db.collection("reports").get());
    const mine = verifiedCtx("u1").firestore();
    await assertFails(mine.collection("reports").get());
  });

  it("一般ユーザーは自分の通報でも、更新・削除はできない", async () => {
    const r = postReport("u1", "p1");
    await seedReport(r);
    const db = verifiedCtx("u1").firestore();
    await assertFails(db.doc(`reports/${r.id}`).update({ status: "resolved" }));
    await assertFails(db.doc(`reports/${r.id}`).delete());
  });

  it("管理者は通報を読める", async () => {
    const r = postReport("u1", "p1");
    await seedReport(r);
    const db = adminCtx("admin1").firestore();
    await assertSucceeds(db.doc(`reports/${r.id}`).get());
  });
});

// ---------- 完全遮断コレクション ----------
describe("Cloud Functions専用コレクション（invites / aiCache / system）", () => {
  it("invitesはクライアントから読み書きできない", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertFails(db.doc("invites/token1").get());
    await assertFails(db.doc("invites/token1").set({ mapId: "m1" }));
  });

  it("aiCacheはクライアントから読み書きできない", async () => {
    const db = verifiedCtx("u1").firestore();
    await assertFails(db.doc("aiCache/key1").get());
    await assertFails(db.doc("aiCache/key1").set({ text: "x" }));
  });

  it("systemはクライアントから読み書きできない（管理者も含む・REL-06）", async () => {
    const userDb = verifiedCtx("u1").firestore();
    await assertFails(userDb.doc("system/aiUsage").get());
    await assertFails(userDb.doc("system/aiUsage").set({ dayCount: 1 }));

    const adminDb = adminCtx("admin1").firestore();
    await assertFails(adminDb.doc("system/aiUsage").get());
  });
});

/**
 * 2要素認証（MFA-01）。
 *
 * 画面で隠すだけでは意味がない（IDトークンを直接使えば Firestore を叩ける）ので、
 * ここで «ルールが実際に止めているか» を確かめる。
 */
describe("2要素認証", () => {
  /** 2要素認証を有効にしていて、最後に通したのが sinceMs 前のトークン */
  function mfaCtx(uid: string, sinceMs: number | null) {
    return verifiedCtx(uid, {
      mfaRequired: true,
      ...(sinceMs === null ? {} : { mfa: now() - sinceMs }),
      // サインインは検証より前（＝同じサインインの中で通した）。
      // テスト基盤が既定で入れる auth_time（=いま）だと、検証がそれより前になってしまう
      auth_time: Math.floor((now() - (sinceMs ?? 0)) / 1000) - 60,
    });
  }

  const DAY = 24 * 60 * 60 * 1000;

  it("有効にしていない人には何も課さない", async () => {
    // 希望者のみの機能。使っていない大多数の邪魔をしてはいけない
    const ctx = verifiedCtx("plain");
    await assertSucceeds(
      ctx.firestore().doc("users/plain").set(validUserDoc("plain")),
    );
  });

  it("有効にしていて、まだ一度も通していなければ拒否する", async () => {
    const ctx = mfaCtx("mfa1", null);
    await assertFails(
      ctx.firestore().doc("users/mfa1").set(validUserDoc("mfa1")),
    );
  });

  it("直近に通していれば通常どおり操作できる", async () => {
    const ctx = mfaCtx("mfa2", 60 * 1000);
    await assertSucceeds(
      ctx.firestore().doc("users/mfa2").set(validUserDoc("mfa2")),
    );
  });

  it("30日を過ぎた検証では拒否する", async () => {
    const ctx = mfaCtx("mfa3", 31 * DAY);
    await assertFails(
      ctx.firestore().doc("users/mfa3").set(validUserDoc("mfa3")),
    );
  });

  it("29日前の検証はまだ通る", async () => {
    const ctx = mfaCtx("mfa4", 29 * DAY);
    await assertSucceeds(
      ctx.firestore().doc("users/mfa4").set(validUserDoc("mfa4")),
    );
  });

  it("マップの読み書きも止まる（プロフィールだけの話ではない）", async () => {
    // マップの中身こそ守りたいもの。ここが素通りしては意味がない
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("maps/m1").set({
        id: "m1",
        ownerId: "mfa5",
        theme: "テーマ",
        nodes: [],
        edges: [],
        createdAt: now(),
        updatedAt: now(),
        visibility: "private",
        sharedWith: {},
      });
    });
    const stale = mfaCtx("mfa5", 31 * DAY);
    await assertFails(stale.firestore().doc("maps/m1").get());
    await assertFails(
      stale.firestore().doc("maps/m1").update({ theme: "書き換え" }),
    );

    const fresh = mfaCtx("mfa5", 60 * 1000);
    await assertSucceeds(fresh.firestore().doc("maps/m1").get());
  });

  it("mfa クレームが数値でなければ通っていない扱いにする", async () => {
    // 型まで保証されるわけではない。文字列で比較が壊れて素通りしないこと
    const ctx = verifiedCtx("mfa6", { mfaRequired: true, mfa: "9999999999999" });
    await assertFails(
      ctx.firestore().doc("users/mfa6").set(validUserDoc("mfa6")),
    );
  });

  it("有効／無効の設定は本人でも書き換えられない", async () => {
    // 書けてしまうと、パスワードを盗んだ相手が自分で無効化して締め出しを解ける
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("users/mfa7").set(
        validUserDoc("mfa7", { twoFactorEnabled: true, twoFactorEnabledAt: now() }),
      );
    });
    const ctx = mfaCtx("mfa7", 60 * 1000);
    await assertFails(
      ctx.firestore().doc("users/mfa7").update({ twoFactorEnabled: false }),
    );
    // 項目ごと落として消すのも禁止（プロフィール保存は全置換なので起こりうる）
    await assertFails(
      ctx.firestore().doc("users/mfa7").set(validUserDoc("mfa7")),
    );
    // 同じ値をそのまま送り返すのは許す（全置換の保存が通らないと困る）
    await assertSucceeds(
      ctx.firestore().doc("users/mfa7").set(
        validUserDoc("mfa7", {
          twoFactorEnabled: true,
          twoFactorEnabledAt: (
            await ctx.firestore().doc("users/mfa7").get()
          ).data()!.twoFactorEnabledAt,
          displayName: "名前だけ変える",
        }),
      ),
    );
  });

  it("新規作成のときに「有効」を名乗れない", async () => {
    const ctx = verifiedCtx("mfa8");
    await assertFails(
      ctx
        .firestore()
        .doc("users/mfa8")
        .set(validUserDoc("mfa8", { twoFactorEnabled: true })),
    );
  });

  it("コードの置き場はクライアントから一切触れない", async () => {
    const ctx = verifiedCtx("mfa9");
    await assertFails(ctx.firestore().doc("twoFactorChallenges/mfa9").get());
    await assertFails(
      ctx.firestore().doc("twoFactorChallenges/mfa9").set({ codeHash: "x" }),
    );
  });
  it("検証より後にサインインした別人は、30日以内でも通れない", async () => {
    // mfa はユーザー単位のクレーム。サインインのたびに消えるわけではないので、
    // パスワードを盗んだ別人が新しく入ったときに素通りしないこと
    const thief = verifiedCtx("mfaA", {
      mfaRequired: true,
      mfa: now() - 2 * DAY, // 本人が2日前に通した
      auth_time: Math.floor(now() / 1000) - 5, // 別人がいま新しくサインイン
    });
    await assertFails(
      thief.firestore().doc("users/mfaA").set(validUserDoc("mfaA")),
    );
  });

  it("同じサインインの中で通した検証は有効", async () => {
    const owner = verifiedCtx("mfaB", {
      mfaRequired: true,
      mfa: now() - 60 * 1000,
      auth_time: Math.floor((now() - 2 * DAY) / 1000), // 2日前にサインイン、1分前にコード
    });
    await assertSucceeds(
      owner.firestore().doc("users/mfaB").set(validUserDoc("mfaB")),
    );
  });

  it("auth_time が数値でないトークンでは束縛せず、従来の30日で判定する", async () => {
    // 前提が外れても、有効にしている人を締め出さないための安全弁。
    // （テスト基盤は auth_time を既定で入れるので、数値でない値で «束縛できない» 状態を作る）
    const ctx = testEnv.authenticatedContext("mfaC", {
      email: "mfaC@example.com",
      email_verified: true,
      mfaRequired: true,
      mfa: now() - 60 * 1000,
      auth_time: null as unknown as number,
    });
    await assertSucceeds(
      ctx.firestore().doc("users/mfaC").set(validUserDoc("mfaC")),
    );
  });

  it("2要素認証を有効にしている人のプロフィール保存が拒否されない", async () => {
    // saveProfile は全置換。控え（twoFactorEnabled）を落とさず送り返せること
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("users/mfaD").set(
        validUserDoc("mfaD", { twoFactorEnabled: true, twoFactorEnabledAt: 1 }),
      );
    });
    const ctx = mfaCtx("mfaD", 60 * 1000);
    await assertSucceeds(
      ctx.firestore().doc("users/mfaD").set(
        validUserDoc("mfaD", {
          twoFactorEnabled: true,
          twoFactorEnabledAt: 1,
          displayName: "名前だけ変える",
        }),
      ),
    );
    // 控えを落とした保存は拒否（無効化を装えないため）
    await assertFails(
      ctx.firestore().doc("users/mfaD").set(validUserDoc("mfaD")),
    );
  });
});

// ---------- 年齢の申告・プロフィール削除・所有者の付け替え（セキュリティ監査） ----------
// 16 歳未満が新しい規約（v4 以降）に同意するときは、保護者の同意の記録が要る。
// 同意そのものは自己申告なので、ルールが強制するのは «記録の有無と型» だけ
describe("保護者の同意（16歳未満）", () => {
  const v4 = (extra: Record<string, unknown> = {}) => ({
    termsVersion: 4,
    termsAcceptedAt: now(),
    ...extra,
  });

  it("15歳が v4 に同意するのに、保護者の同意の記録が無ければ拒否", async () => {
    const db = verifiedCtx("g1").firestore();
    await assertFails(db.doc("users/g1").set(validUserDoc("g1", { age: 15, ...v4() })));
  });

  it("15歳でも保護者の同意の記録があれば保存できる", async () => {
    const db = verifiedCtx("g2").firestore();
    await assertSucceeds(
      db.doc("users/g2").set(
        validUserDoc("g2", { age: 15, ...v4({ guardianConsentAt: now() }) }),
      ),
    );
  });

  it("旧版（v3）に同意したままの15歳は、記録が無くても通常どおり保存できる", async () => {
    const db = verifiedCtx("g3").firestore();
    await assertSucceeds(
      db.doc("users/g3").set(
        validUserDoc("g3", { age: 15, termsVersion: 3, termsAcceptedAt: now() }),
      ),
    );
  });

  it("16歳は保護者の同意の記録が無くても v4 に同意できる", async () => {
    const db = verifiedCtx("g4").firestore();
    await assertSucceeds(db.doc("users/g4").set(validUserDoc("g4", { age: 16, ...v4() })));
  });

  it("記録は数値（日時）のみ", async () => {
    const db = verifiedCtx("g5").firestore();
    await assertFails(
      db.doc("users/g5").set(
        validUserDoc("g5", { age: 15, ...v4({ guardianConsentAt: "yes" }) }),
      ),
    );
  });

  it("年齢の判定は申告値ではなく誕生日で行う（誕生日上 15 歳が age 16 と名乗っても要る）", async () => {
    const db = verifiedCtx("g6").firestore();
    // ルールは age と誕生日の ±1 のずれを許すので、age だけで判定すると素通りになる
    await assertFails(
      db.doc("users/g6").set(
        validUserDoc("g6", { birthDate: birthDateForAge(15), age: 16, ...v4() }),
      ),
    );
  });
  it("日本時間で今日 16 歳になった人は、保護者の同意の記録なしで v4 に同意できる", async () => {
    // 画面は日本時間で年齢を判定する。ルールが UTC で判定すると、誕生日の 0〜9 時
    // （UTC ではまだ前日）だけ 15 歳と見なして拒否してしまう。
    // エミュレータの時刻は止められないので、この食い違いを再現できるのは
    // 日本時間 0〜9 時に実行したときだけ（それ以外の時間帯は常に通る）
    const jst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    const birthDate = `${jst.getUTCFullYear() - 16}-${String(jst.getUTCMonth() + 1).padStart(2, "0")}-${String(jst.getUTCDate()).padStart(2, "0")}`;
    const db = verifiedCtx("g7").firestore();
    await assertSucceeds(
      db.doc("users/g7").set(validUserDoc("g7", { birthDate, age: 16, ...v4() })),
    );
  });

  it("大人の誕生日で登録した人が 16 歳未満に直すときは、保護者の同意の記録が要る", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc("users/g8")
        .set(validUserDoc("g8", { birthDate: birthDateForAge(20), age: 20, ...v4() }));
    });
    const db = verifiedCtx("g8").firestore();
    const corrected = {
      birthDate: birthDateForAge(15),
      age: 15,
      birthDateEdits: 1,
    };
    // 記録が無いまま直すと拒否（設定画面は保護者の同意を取り直してから保存する）
    await assertFails(
      db.doc("users/g8").set(validUserDoc("g8", { ...corrected, ...v4() })),
    );
    await assertSucceeds(
      db
        .doc("users/g8")
        .set(validUserDoc("g8", { ...corrected, ...v4({ guardianConsentAt: now() }) })),
    );
  });
});

describe("年齢の申告", () => {
  it("新規作成は誕生日が必須", async () => {
    const db = verifiedCtx("a1").firestore();
    await assertFails(db.doc("users/a1").set(legacyUserDoc("a1")));
    await assertSucceeds(db.doc("users/a1").set(validUserDoc("a1")));
  });

  it("誕生日と食い違う年齢は保存できない（15歳未満が30歳を名乗れない）", async () => {
    const db = verifiedCtx("a2").firestore();
    await assertFails(
      db.doc("users/a2").set(
        validUserDoc("a2", { birthDate: birthDateForAge(12), age: 30 }),
      ),
    );
  });

  it("誕生日をまたいだ古い年齢（±1）は受け付ける", async () => {
    const db = verifiedCtx("a3").firestore();
    await assertSucceeds(
      db.doc("users/a3").set(
        validUserDoc("a3", { birthDate: birthDateForAge(20), age: 19 }),
      ),
    );
  });

  it("形式の不正な誕生日は拒否", async () => {
    const db = verifiedCtx("a4").firestore();
    await assertFails(
      db.doc("users/a4").set(validUserDoc("a4", { birthDate: "2000/01/01" })),
    );
  });

  it("誕生日の無い旧プロフィールは、年齢を書き換えられない", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("users/a5").set(legacyUserDoc("a5", 12));
    });
    const db = verifiedCtx("a5").firestore();
    // 12歳が30歳に書き換える → 拒否
    await assertFails(db.doc("users/a5").set(legacyUserDoc("a5", 30)));
    // 同じ値のまま他の項目を更新するのは許す
    await assertSucceeds(
      db.doc("users/a5").set({ ...legacyUserDoc("a5", 12), displayName: "変更" }),
    );
    // 誕生日を足して年齢を確定させるのも許す
    await assertSucceeds(
      db.doc("users/a5").set(validUserDoc("a5", { age: 12 })),
    );
  });

  it("15歳以上の判定は申告値ではなく誕生日で行う", async () => {
    // age を偽った古いデータ（ルール導入前）が残っていても、投稿はできない
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("users/a6").set({
        ...validUserDoc("a6", { birthDate: birthDateForAge(12) }),
        age: 30,
      });
      await ctx.firestore().doc("users/a7").set(legacyUserDoc("a7", 30));
    });
    const post = (id: string, uid: string) => ({
      id,
      authorUid: uid,
      authorName: null,
      theme: "テーマ",
      rootLabel: "ルート",
      nodes: [{ label: "ルート", role: "root" }],
      edges: [],
      commentCount: 0,
      createdAt: now(),
    });
    await assertFails(
      verifiedCtx("a6").firestore().doc("posts/pa6").set(post("pa6", "a6")),
    );
    // 誕生日の無い旧プロフィールは、従来どおり age で判定する
    await assertSucceeds(
      verifiedCtx("a7").firestore().doc("posts/pa7").set(post("pa7", "a7")),
    );
  });
});

describe("プロフィールの削除", () => {
  it("本人でも直接は消せない（退会は deleteAccount を通す）", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("users/d1").set(validUserDoc("d1"));
    });
    await assertFails(verifiedCtx("d1").firestore().doc("users/d1").delete());
    await assertSucceeds(adminCtx("adm").firestore().doc("users/d1").delete());
  });
});

describe("マップの所有者", () => {
  it("所有者でも ownerId を他人へ付け替えられない", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("maps/o1").set({
        id: "o1",
        theme: "テーマ",
        nodes: [],
        edges: [],
        currentTurn: "user",
        turnCount: 0,
        aiGauge: 0,
        ownerId: "own1",
        visibility: "private",
        sharedWith: {},
        createdAt: now(),
        updatedAt: now(),
      });
    });
    const db = verifiedCtx("own1").firestore();
    await assertFails(db.doc("maps/o1").update({ ownerId: "victim" }));
    await assertSucceeds(db.doc("maps/o1").update({ theme: "更新" }));
  });
});
