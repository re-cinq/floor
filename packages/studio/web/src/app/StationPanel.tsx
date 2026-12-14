import { useState } from "react";
import type { CollectionView, NodeView } from "@protocol";
import type { StudioConnection, ExperimentListings } from "@/socket/studio-connection";
import LabelledList from "./LabelledList";
import NewExperiment from "./NewExperiment";
import { coverageSentence } from "./need-coverage-wording";
import styles from "./experiment.module.css";

/** What an agent station needs to show its experiments: the page's listings and the ways to open one or start one. */
export interface StationExperiments {
  studio: StudioConnection;
  collection: CollectionView;
  line: string;
  listings: ExperimentListings;
  problem?: string;
  onOpen: (experimentId: string) => void;
  onCreated: (experimentId: string) => void;
}

/** The inspector's Station panel: for an agent station its experiments, then the description, each need with how it is covered, each produce with its readers, and the outcomes. */
export default function StationPanel({ node, experiments }: { node: NodeView; experiments?: StationExperiments }) {
  return (
    <>
      {experiments && node.kind === "agent" && <StationExperimentsControl experiments={experiments} station={node.id} />}
      {node.description && <p>{node.description}</p>}
      <LabelledList label="Needs" entries={node.needs.map((need) => `${need.name}: ${coverageSentence(need.coverage)}`)} />
      <LabelledList label="Produces" entries={node.produces.map(produceEntry)} />
      <LabelledList label="Outcomes" entries={node.outcomes.map((outcome) => described(outcome, node.outcomeDescriptions?.[outcome]))} />
    </>
  );
}

function StationExperimentsControl({ experiments, station }: { experiments: StationExperiments; station: string }) {
  const [open, setOpen] = useState(false);
  const here = experimentsOf(experiments.listings, experiments.line, station);
  const alert = experiments.problem && <p role="alert">{experiments.problem}</p>;

  if (here.length === 0) return <>{alert}<NewExperiment studio={experiments.studio} collection={experiments.collection} start={{ line: experiments.line, station }} onCreated={experiments.onCreated} /></>;

  return (
    <div>
      {alert}
      <button type="button" className={styles.quiet} aria-expanded={open} onClick={() => setOpen(!open)}>{`Experiments · ${here.length}`}</button>
      {open && (
        <ul role="menu" aria-label="Experiments">
          {here.map((listing) => (
            <li key={listing.id} role="none">
              <button type="button" role="menuitem" className={styles.quiet} onClick={() => experiments.onOpen(listing.id)}>{rowText(listing)}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Listing = ExperimentListings[number];

/** The listings of this line and station whose line is still in the pack, the newest run first and those with no cell by id. */
function experimentsOf(listings: ExperimentListings, line: string, station: string): Listing[] {
  const here = listings.filter((listing) => listing.line === line && listing.station === station);

  return here.sort((left, right) => (right.latest_at ?? "").localeCompare(left.latest_at ?? "") || left.id.localeCompare(right.id));
}

function rowText(listing: Listing): string {
  const chip = listing.state && (listing.state === "current" ? "current" : "older version");

  return [listing.id, dayOf(listing.latest_at), listing.best_arm ?? "–", chip].filter((part) => part !== undefined).join(" · ");
}

function dayOf(latestAt: string | undefined): string {
  if (!latestAt) return "no runs";
  const date = new Date(latestAt);

  return Number.isNaN(date.getTime()) ? latestAt : date.toLocaleDateString();
}

function produceEntry({ name, readBy, description }: NodeView["produces"][number]): string {
  return described(readBy.length ? `${name}: read by ${readBy.join(", ")}` : name, description);
}

function described(text: string, description: string | undefined): string {
  return description ? `${text} — ${description}` : text;
}
