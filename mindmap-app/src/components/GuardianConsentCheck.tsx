/**
 * 16歳未満の利用者に出す、保護者の同意のチェック（登録時・規約の再同意時）。
 * 同意は自己申告。チェックされると guardianConsentAt が記録される。
 */
export function GuardianConsentCheck({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-[12px] border border-line bg-card p-4">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-current text-accent"
      />
      <span className="text-[12.5px] leading-[1.8] text-muted">
        <strong className="text-ink">保護者の方へ：</strong>
        16 歳未満の方のご利用には、保護者の方の同意が必要です。保護者の方が利用規約とプライバシーポリシー（日本国外の事業者への情報の提供〈第5条〉を含む）を確認し、利用に同意しています。
      </span>
    </label>
  );
}
