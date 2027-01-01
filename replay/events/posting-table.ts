// The rules of posting.maude are POST /events and the cancel route.
import type { FloorBackend } from "../floor.js";
import { PostingReplay, type Given } from "./posting-replay.js";

export function postingTable(backend: FloorBackend) {
  let replay: PostingReplay;

  const start = async (run: Given["run"], outsidePostsLeft: Given["outsidePostsLeft"], runPostLeft: Given["runPostLeft"]) => {
    replay = await PostingReplay.open(backend, { run, outsidePostsLeft, runPostLeft });
  };

  return { read: () => replay.facts(), table: { start, ...stepsOn(() => replay) } };
}

function stepsOn(replay: () => PostingReplay) {
  const eventsOutsideEventIsPosted = () => replay().postOutside();
  const eventsEventIsPostedForRun = () => replay().postForRun();
  const personCancelsRun = () => replay().cancel();

  return {
    "events-outside-event-is-posted": eventsOutsideEventIsPosted,
    "events-event-is-posted-for-run": eventsEventIsPostedForRun,
    "person-cancels-run": personCancelsRun,
  };
}
