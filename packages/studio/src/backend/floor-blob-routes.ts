import { MAX_BLOB_BYTES, wasGivenBlob } from "@re-cinq/floor-assembly-lines";
import type { BlobStore } from "../test-floor/blob-store.js";
import { answerBadRequest, answerJson, answerNotFound, answerPayloadTooLarge, CREATED, SUCCESS } from "./floor-answers.js";
import type { GivenNeeds } from "./floor-brief-route.js";
import { bytesOf } from "./floor-request-body.js";
import type { Route } from "./floor-route.js";

interface BlobServices {
  blobs: BlobStore;
  givenNeeds: GivenNeeds;
}

export const blobRoutesOf = ({ blobs, givenNeeds }: BlobServices): Route[] => [
  {
    method: "GET",
    pattern: /^\/blobs\/([^/]+)$/,
    visitsToo: true,
    answer: async (request, response, [hash], credentials) => {
      const isCovered = credentials.kind !== "visit" || wasGivenBlob(hash, givenNeeds.get(credentials.visitId) ?? []);
      const blob = isCovered ? await blobs.read(hash) : undefined;

      if (!blob) return answerNotFound(response, `no blob "${hash}"`);
      response.writeHead(SUCCESS, { "Content-Type": blob.contentType }).end(blob.bytes);
    },
  },
  {
    method: "POST",
    pattern: /^\/blobs$/,
    visitsToo: true,
    answer: async (request, response) => {
      if (Number(request.headers["content-length"]) > MAX_BLOB_BYTES) return answerPayloadTooLarge(response, MAX_BLOB_BYTES);

      await blobs
        .store(await bytesOf(request), request.headers["content-type"] ?? "application/octet-stream")
        .then((blobRef) => answerJson(response, blobRef, CREATED), (error: Error) => answerBadRequest(response, error.message));
    },
  },
];
