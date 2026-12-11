"use client";

import { create } from "zustand";
import type { CommentNode } from "@/lib/lemmy/types";

export interface VoteSnapshot {
  score: number;
  myVote: -1 | 0 | 1;
  updatedAt: number;
}

interface VoteStoreState {
  votes: Record<string, VoteSnapshot>;
  recordVote: (params: {
    kind: "post" | "comment";
    id: number;
    apId?: string;
    score: number;
    myVote: -1 | 0 | 1;
  }) => void;
  reconcileFetchedComments: (
    comments: CommentNode[],
    fetchStartedAt: number
  ) => void;
  clearVotes: () => void;
}

export function getVoteStoreKeys(
  kind: "post" | "comment",
  id: number,
  apId?: string
): string[] {
  const keys = [`${kind}:${id}`];
  if (apId) keys.push(`${kind}:ap:${apId}`);
  return keys;
}

function collectCommentKeys(
  nodes: CommentNode[],
  keys: Set<string>
): void {
  for (const node of nodes) {
    keys.add(`comment:${node.id}`);
    if (node.apId) keys.add(`comment:ap:${node.apId}`);
    if (node.children.length > 0) {
      collectCommentKeys(node.children, keys);
    }
  }
}

export const useVoteStore = create<VoteStoreState>((set) => ({
  votes: {},

  recordVote: ({ kind, id, apId, score, myVote }) =>
    set((state) => {
      const next = { ...state.votes };
      const snapshot: VoteSnapshot = {
        score,
        myVote,
        updatedAt: Date.now(),
      };
      for (const key of getVoteStoreKeys(kind, id, apId)) {
        next[key] = snapshot;
      }
      return { votes: next };
    }),

  reconcileFetchedComments: (comments, fetchStartedAt) =>
    set((state) => {
      if (Object.keys(state.votes).length === 0) return state;
      const fetchedKeys = new Set<string>();
      collectCommentKeys(comments, fetchedKeys);
      let changed = false;
      const next = { ...state.votes };
      for (const key of fetchedKeys) {
        const entry = next[key];
        if (entry && entry.updatedAt < fetchStartedAt) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? { votes: next } : state;
    }),

  clearVotes: () => set({ votes: {} }),
}));
