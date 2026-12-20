import { useMemo, useState, type FormEvent } from "react";
import type {
  ComplaintCategory,
  KakaoTemplate,
  Overview,
} from "../../shared/types";
import {
  CATEGORY_LABEL,
  COMPLAINT_STATUS_LABEL,
} from "../../shared/types";
import { formatTimeKst } from "../../shared/time";
import { storeNameMap } from "../ui";
import { CloseIcon, MessageIcon, PlusIcon, SendIcon } from "../icons";

interface ComplaintsTabProps {
  overview: Overview;
  selectedStoreId: number | null;
  onClearStore: () => void;
  busy: boolean;
  onCreateComplaint: (input: {
    store_id: number;
    nickname: string;
    message: string;
    category?: ComplaintCategory;
  }) => Promise<boolean>;
  onReplyComplaint: (id: number) => void;
  onResolveComplaint: (id: number) => void;
  onToggleTemplate: (tpl: KakaoTemplate) => void;
  onSaveTemplate: (id: number, patch: { template?: string; keywords?: string[] }) => Promise<boolean>;
}

const CATEGORY_OPTIONS: ComplaintCategory[] = ["hvac", "noise", "payment", "facility", "wifi", "other"];

interface TemplateDraft {
  keywords: string;
  template: string;
}

function splitKeywords(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
}

export default function ComplaintsTab({
  overview,
  selectedStoreId,
  onClearStore,
  busy,
  onCreateComplaint,
  onReplyComplaint,
  onResolveComplaint,
  onToggleTemplate,
  onSaveTemplate,
}: ComplaintsTabProps) {
  const names = useMemo(() => storeNameMap(overview), [overview]);
  const firstStoreId = overview.stores[0]?.store.id ?? null;

  const [formOpen, setFormOpen] = useState(false);
  const [formStoreId, setFormStoreId] = useState<number | "">(selectedStoreId ?? firstStoreId ?? "");
  const [formNickname, setFormNickname] = useState("");
  const [formCategory, setFormCategory] = useState<ComplaintCategory | "">("");
  const [formMessage, setFormMessage] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, TemplateDraft>>({});
  const [savingTemplate, setSavingTemplate] = useState<number | null>(null);

  const complaints = selectedStoreId !== null
    ? overview.complaints.filter((c) => c.storeId === selectedStoreId)
    : overview.complaints;

  const openForm = () => {
    setFormStoreId(selectedStoreId ?? firstStoreId ?? "");
    setFormError(null);
    setFormOpen((v) => !v);
  };

  const submitComplaint = async (e: FormEvent) => {
    e.preventDefault();
    if (formStoreId === "") {
      setFormError("매장을 선택하세요.");
      return;
    }
    if (!formNickname.trim() || !formMessage.trim()) {
      setFormError("민원인 닉네임과 내용을 모두 입력하세요.");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    const ok = await onCreateComplaint({
      store_id: Number(formStoreId),
      nickname: formNickname.trim(),
      message: formMessage.trim(),
      category: formCategory === "" ? undefined : formCategory,
    });
    setSubmitting(false);
    if (ok) {
      setFormOpen(false);
      setFormNickname("");
      setFormMessage("");
      setFormCategory("");
    }
  };

  const draftFor = (t: KakaoTemplate): TemplateDraft =>
    drafts[t.id] ?? { keywords: t.keywords.join(", "), template: t.template };

  const updateDraft = (t: KakaoTemplate, patch: Partial<TemplateDraft>) => {
    setDrafts((cur) => ({ ...cur, [t.id]: { ...draftFor(t), ...patch } }));
  };

  const saveTemplate = async (t: KakaoTemplate) => {
    const draft = draftFor(t);
    const keywords = splitKeywords(draft.keywords);
    if (keywords.length === 0) {
      setDrafts((cur) => ({ ...cur }));
      return;
    }
    setSavingTemplate(t.id);
    const ok = await onSaveTemplate(t.id, { keywords, template: draft.template });
    setSavingTemplate(null);
    if (ok) {
      setDrafts((cur) => {
        const next = { ...cur };
        delete next[t.id];
        return next;
      });
    }
  };

  const enabledCount = overview.templates.filter((t) => t.enabled).length;

  return (
    <div className="tab-panel">
      <div className="tab-toolbar">
        <div>
          <h3 className="tab-title">민원 · 카톡 자동화 <span className="tab-title-sub">카카오톡 민원 피드 · 자동 응답</span></h3>
          <p className="tab-desc">카카오톡으로 접수된 민원을 모아 보고, 키워드에 맞는 자동 답장을 보냅니다.</p>
        </div>
        <div className="tab-actions">
          <button type="button" className={`btn-primary ${formOpen ? "is-active" : ""}`} onClick={openForm}>
            {formOpen ? <CloseIcon size={16} /> : <PlusIcon size={16} />}
            {formOpen ? "접수 창 닫기" : "테스트 민원 접수"}
          </button>
        </div>
      </div>

      {selectedStoreId !== null && (
        <div className="scope-note">
          선택한 매장만 표시 중
          <button type="button" className="link-more" onClick={onClearStore}>전체 매장 보기</button>
        </div>
      )}

      <div className="complaints-grid">
        <div className="complaints-col">
          <div className="col-head">
            <h4><MessageIcon size={17} /> 카카오톡 민원 피드</h4>
            <span className="col-meta">
              접수 {complaints.filter((c) => c.status === "received").length}건 · 오늘 {complaints.length}건
            </span>
          </div>

          {formOpen && (
            <form className="complaint-form" onSubmit={submitComplaint}>
              <div className="form-row">
                <label className="field">
                  <span className="field-label">매장</span>
                  <select value={formStoreId} onChange={(e) => setFormStoreId(e.target.value === "" ? "" : Number(e.target.value))}>
                    {overview.stores.map(({ store }) => (
                      <option key={store.id} value={store.id}>{store.shortName}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">카테고리</span>
                  <select value={formCategory} onChange={(e) => setFormCategory(e.target.value as ComplaintCategory | "")}>
                    <option value="">자동 분류</option>
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field">
                <span className="field-label">민원인 닉네임</span>
                <input type="text" value={formNickname} maxLength={30} placeholder="예: 시험준비생" onChange={(e) => setFormNickname(e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">민원 내용</span>
                <input type="text" value={formMessage} maxLength={500} placeholder="예: 에어컨이 너무 추워요" onChange={(e) => setFormMessage(e.target.value)} />
              </label>
              {formError && <div className="form-error">{formError}</div>}
              <div className="form-actions">
                <button type="submit" className="btn-primary" disabled={submitting || busy}>
                  <SendIcon size={15} /> 민원 접수하기
                </button>
                <span className="muted">접수하면 활성 템플릿 키워드와 대조해 자동 답장을 보냅니다.</span>
              </div>
            </form>
          )}

          {complaints.length === 0 ? (
            <p className="empty-text">이 매장에는 오늘 접수된 민원이 없어요.</p>
          ) : (
            <div className="complaint-list">
              {complaints.map((c) => (
                <article className={`complaint-card status-${c.status}`} key={c.id} data-complaint-id={c.id}>
                  <div className="complaint-top">
                    <span className={`cat-pill cat-${c.category}`}>{CATEGORY_LABEL[c.category]}</span>
                    <span className="complaint-store">{names.get(c.storeId) ?? "매장"}</span>
                    <span className="complaint-time num">{formatTimeKst(c.createdAt)}</span>
                    <span className={`status-badge complaint-${c.status}`}>{COMPLAINT_STATUS_LABEL[c.status]}</span>
                  </div>
                  <div className="complaint-nick">{c.nickname}</div>
                  <p className="complaint-msg">{c.message}</p>
                  {c.replyText && (
                    <div className="reply-bubble">
                      <span className="reply-tag">{c.templateId ? "자동 답장" : "답장"}</span>
                      <span>{c.replyText}</span>
                    </div>
                  )}
                  <div className="complaint-actions">
                    {c.status !== "resolved" ? (
                      <>
                        <button type="button" className="btn-soft" disabled={busy} onClick={() => onReplyComplaint(c.id)}>
                          <SendIcon size={14} /> {c.replyText ? "카톡 답장 다시 보내기" : "카톡 답장 발송"}
                        </button>
                        <button type="button" className="btn-outline" disabled={busy} onClick={() => onResolveComplaint(c.id)}>
                          처리 완료
                        </button>
                      </>
                    ) : (
                      <span className="resolved-note">✓ 처리 완료됨</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="automation-col">
          <div className="col-head">
            <h4><SendIcon size={17} /> 자동 카톡 발송 설정</h4>
            <span className="col-meta">ON {enabledCount}/{overview.templates.length}</span>
          </div>
          <p className="col-desc">
            ON인 템플릿의 키워드가 민원 내용에 들어 있으면 자동으로 답장을 보내고 발송 로그에 남깁니다.
          </p>

          <div className="template-list">
            {overview.templates.map((t) => {
              const draft = draftFor(t);
              const dirty =
                draft.template !== t.template || draft.keywords !== t.keywords.join(", ");
              return (
                <div className={`tpl-card ${t.enabled ? "" : "is-off"}`} key={t.id} data-template-id={t.id}>
                  <div className="tpl-top">
                    <div className="tpl-title-wrap">
                      <span className="tpl-title">{t.title}</span>
                      <span className={`cat-pill cat-${t.category}`}>{CATEGORY_LABEL[t.category]}</span>
                    </div>
                    <button
                      type="button"
                      className={`switch ${t.enabled ? "on" : ""}`}
                      role="switch"
                      aria-checked={t.enabled}
                      aria-label={`${t.title} 자동응답 ${t.enabled ? "끄기" : "켜기"}`}
                      disabled={busy}
                      onClick={() => onToggleTemplate(t)}
                    >
                      <span className="switch-track" aria-hidden="true"><span className="switch-knob" /></span>
                      <span className="switch-text">{t.enabled ? "ON" : "OFF"}</span>
                    </button>
                  </div>
                  <label className="tpl-field">
                    <span>키워드 <em>쉼표(,)로 구분</em></span>
                    <input
                      type="text"
                      value={draft.keywords}
                      placeholder="예: 춥다, 추워, 에어컨"
                      onChange={(e) => updateDraft(t, { keywords: e.target.value })}
                    />
                  </label>
                  <label className="tpl-field">
                    <span>자동 응답 내용</span>
                    <textarea
                      rows={3}
                      value={draft.template}
                      onChange={(e) => updateDraft(t, { template: e.target.value })}
                    />
                  </label>
                  <div className="tpl-foot">
                    <span className="muted tpl-hint">변수: {"{name}"} · {"{store}"}</span>
                    <button
                      type="button"
                      className="btn-soft"
                      disabled={!dirty || busy || savingTemplate === t.id}
                      onClick={() => saveTemplate(t)}
                    >
                      {savingTemplate === t.id ? "저장 중…" : "템플릿 저장"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="col-head logs-head">
            <h4><MessageIcon size={17} /> 발송 로그</h4>
            <span className="col-meta">오늘 자동 {overview.kpi.autoRepliesToday}건 · 수동 {overview.kpi.manualRepliesToday}건</span>
          </div>
          {overview.messages.length === 0 ? (
            <p className="empty-text">아직 발송된 카톡이 없어요.</p>
          ) : (
            <ul className="log-list">
              {overview.messages.map((m) => (
                <li key={m.id} className="log-item">
                  <div className="log-top">
                    <span className={`log-kind ${m.kind}`}>{m.kind === "auto" ? "자동" : "수동"}</span>
                    <span className="log-nick">{m.nickname}</span>
                    <span className="log-store">{names.get(m.storeId) ?? "매장"}</span>
                    <span className="log-time num">{formatTimeKst(m.sentAt)}</span>
                  </div>
                  <p className="log-body">{m.body}</p>
                </li>
              ))}
            </ul>
          )}
          <p className="col-note">
            외부 카톡 봇·채널은 <code>POST /api/webhooks/kakao</code> 로 민원을 전달할 수 있어요. 답장 발송은 현재 시뮬레이션으로 기록됩니다.
          </p>
        </div>
      </div>
    </div>
  );
}
