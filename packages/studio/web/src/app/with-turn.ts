import type { TestTurnFrame } from "@/socket/studio-connection";
import type { VisitAnswer } from "./use-visit-answer";

type DetailAnswer = Extract<VisitAnswer, { detail: unknown }>;

const isDetail = (answer: VisitAnswer | undefined): answer is DetailAnswer => !!answer && "detail" in answer;

const isTurnOfVisit = (turn: TestTurnFrame, run: string, answer: DetailAnswer): boolean => turn.run === run && turn.visit === answer.visit;

const isNewer = (turn: TestTurnFrame, answer: DetailAnswer): boolean => turn.seq > (answer.detail.lastTurnSeq ?? 0);

/** The answer with a pushed turn appended, unless the turn is of another visit or one the answer already holds. */
export function withTurn(answer: VisitAnswer | undefined, run: string, turn: TestTurnFrame): VisitAnswer | undefined {
  if (!isDetail(answer) || !isTurnOfVisit(turn, run, answer) || !isNewer(turn, answer)) return answer;

  return { ...answer, detail: { ...answer.detail, transcript: [...(answer.detail.transcript ?? []), { stream: "stdout", text: turn.line }], lastTurnSeq: turn.seq } };
}
