import { useEffect, useState } from "react";
import type { MockedAnswer, MockHarness } from "@/socket/studio-connection";
import { isReport } from "./event-json";
import type { Answer } from "./use-answer";
import type { TestRunControls } from "./use-test-run";
import type { StandInAction } from "./stand-in-report";

type MockControls = Pick<TestRunControls, "mockHarness" | "mockAnswer">;

interface MockAnswerProps {
  controls: MockControls | undefined;
  run: string;
  visit: string;
  actions: StandInAction[];
  answer: Answer;
}

type Harness = NonNullable<MockHarness["harness"]>;

type Result = { status: string } | { refusal: string };

const harnessLabel = (harness: Harness) => harness === "claude" ? "Claude" : "Codex";

export default function MockAnswer({ controls, run, visit, actions, answer }: MockAnswerProps) {
  const harness = useMockHarness(controls);
  const mocked = outcomeToMock(actions, answer.chosen.outcome);
  if (!controls || harness === null || mocked === undefined) return null;

  return <MockButton ask={() => controls.mockAnswer(run, visit, mocked)} harness={harness} answer={answer} />;
}

function outcomeToMock(actions: StandInAction[], chosen: string): string | undefined {
  const reportOutcomes = actions.filter(isReport).map(({ outcome }) => outcome);

  return reportOutcomes.includes(chosen) ? chosen : reportOutcomes.at(0);
}

function useMockHarness(controls: MockControls | undefined): MockHarness["harness"] {
  const [harness, setHarness] = useState<MockHarness["harness"]>(null);

  useEffect(() => {
    void controls?.mockHarness().then((found) => setHarness(found.harness), () => undefined);
  }, [controls]);

  return harness;
}

function MockButton({ ask, harness, answer }: { ask: () => Promise<MockedAnswer>; harness: Harness; answer: Answer }) {
  const [isMocking, setIsMocking] = useState(false);
  const [result, setResult] = useState<Result>();
  const name = harnessLabel(harness);

  const mock = async () => {
    setIsMocking(true);
    setResult(undefined);
    await ask().then(
      (made) => {
        answer.fill({ outcome: made.outcome, entered: { ...made.produced, ...made.files }, picked: {} });
        setResult({ status: `Mocked by ${name}: the format is checked, the content is made up.` });
      },
      (error: Error) => setResult({ refusal: error.message }),
    );
    setIsMocking(false);
  };

  return (
    <>
      <button type="button" data-quiet disabled={isMocking} onClick={() => void mock()}>{isMocking ? "Mocking…" : `Mock with ${name}`}</button>
      {result && ("status" in result ? <p role="status">{result.status}</p> : <p role="alert">{result.refusal}</p>)}
    </>
  );
}
