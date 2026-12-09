import { HttpError, uuid } from './validation';

export const boardKinds = {
  technical: { label: '기술 질문', icon: 'M8 9a4 4 0 1 1 6 3.5c-1.2.7-2 1.5-2 3M12 19h.01M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0' },
  ideas: { label: '아이디어 모집', icon: 'M9 18h6m-5 3h4M8 15a6 6 0 1 1 8 0l-1 1h-6z' },
  feedback: { label: '의견 요청', icon: 'M4 5h16v11h-9l-5 4v-4H4zM8 9h8m-8 3h5' },
  announcement: { label: '공지사항', icon: 'M4 10v4h4l8 4V6l-8 4zm4 4 2 5m9-9 2-2m-2 5h3m-3 2 2 2' },
} as const;

export type BoardKind = keyof typeof boardKinds;
export type BoardCursor = { id: string; created_at: string };
export type BoardPost = BoardCursor & { kind: BoardKind; title: string; closed: boolean };
export type BoardDetail = BoardPost & { body: string };
export type BoardComment = BoardCursor & { body: string; canEdit: boolean; canRemove: boolean };
export type BoardQuery = { post?: string; type?: BoardKind; before?: BoardCursor };
export type BoardState = { next: BoardCursor | null; isOwner: boolean; isPublic: boolean; canComment: boolean } & (
  { post: null; items: BoardPost[] } | { post: BoardDetail; items: BoardComment[] }
);

export const boardLimits = { title: 120, post: 5000, comment: 1000 };
export const isBoardKind = (value: unknown): value is BoardKind =>
  typeof value === 'string' && Object.hasOwn(boardKinds, value);

const actionFields = {
  create_post: ['kind', 'title', 'body'],
  edit_post: ['post', 'kind', 'title', 'body'],
  remove_post: ['post'],
  close_post: ['post'],
  open_post: ['post'],
  create_comment: ['post', 'body'],
  edit_comment: ['post', 'comment', 'body'],
  remove_comment: ['post', 'comment'],
} as const;

type BoardAction = keyof typeof actionFields;
const invalidBoardInput = () => new HttpError(400, 'INPUT', '게시글 또는 댓글 입력을 확인해 주세요.');

export function boardQuery(post: unknown, type: unknown, before: unknown): BoardQuery {
  if ((post != null && !uuid(post)) || (type != null && (!isBoardKind(type) || post != null))) throw invalidBoardInput();
  let cursor: BoardCursor | undefined;
  if (before != null) {
    if (typeof before !== 'string' || before.length > 75) throw invalidBoardInput();
    const [created_at, id, extra] = before.split(',');
    if (extra !== undefined || !uuid(id) ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(created_at) ||
        !Number.isFinite(Date.parse(created_at))) throw invalidBoardInput();
    cursor = { created_at, id };
  }
  return { post: post ?? undefined, type: type ?? undefined, before: cursor };
}

export function boardMutation(input: Record<string, unknown>) {
  const { action, ...payload } = input;
  if (typeof action !== 'string' || !Object.hasOwn(actionFields, action)) throw invalidBoardInput();
  const fields: readonly string[] = actionFields[action as BoardAction];
  if (Object.keys(payload).length !== fields.length || fields.some(key => !Object.hasOwn(payload, key))) throw invalidBoardInput();
  const { post, comment, kind, title, body } = payload;
  const validText = (value: unknown, max: number): value is string =>
    typeof value === 'string' && value.length <= max && Boolean(value.trim()) && !value.includes('\0');
  if ((post !== undefined && !uuid(post)) || (comment !== undefined && !uuid(comment)) ||
      (kind !== undefined && !isBoardKind(kind)) || (title !== undefined && !validText(title, boardLimits.title)) ||
      (body !== undefined && !validText(body, title === undefined ? boardLimits.comment : boardLimits.post))) throw invalidBoardInput();
  return { p_action: action, p_post: post ?? null, p_comment: comment ?? null, p_kind: kind ?? null,
    p_title: typeof title === 'string' ? title.trim() : null, p_body: typeof body === 'string' ? body.trim() : null };
}
