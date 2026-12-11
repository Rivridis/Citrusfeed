import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type {
  CommentNode,
  FeedPage,
  FeedPost,
  UserProfileData,
} from "./types";

export function updateCommentVoteInTree(
  nodes: CommentNode[],
  match: { id: number; apId?: string },
  score: number,
  myVote: -1 | 0 | 1
): CommentNode[] {
  let changed = false;
  const nextNodes = nodes.map((node) => {
    const isMatch =
      node.id === match.id || (Boolean(match.apId) && node.apId === match.apId);
    const updatedChildren =
      node.children.length > 0
        ? updateCommentVoteInTree(node.children, match, score, myVote)
        : node.children;

    if (!isMatch && updatedChildren === node.children) {
      return node;
    }

    changed = true;
    return {
      ...node,
      ...(isMatch ? { score, myVote } : {}),
      children: updatedChildren,
    };
  });

  return changed ? nextNodes : nodes;
}

function updatePostInList(
  posts: FeedPost[],
  match: { id: number; apId?: string },
  score: number,
  myVote: -1 | 0 | 1
): FeedPost[] {
  let changed = false;
  const next = posts.map((post) => {
    const isMatch =
      post.id === match.id || (Boolean(match.apId) && post.apId === match.apId);
    if (!isMatch) return post;
    changed = true;
    return { ...post, score, myVote };
  });
  return changed ? next : posts;
}

export function syncVoteInQueryCaches(
  queryClient: QueryClient,
  params: {
    kind: "post" | "comment";
    id: number;
    apId?: string;
    score: number;
    myVote: -1 | 0 | 1;
  }
): void {
  const { kind, id, apId, score, myVote } = params;
  const match = { id, apId };

  if (kind === "comment") {
    queryClient.setQueriesData<CommentNode[]>(
      { queryKey: ["post-comments"] },
      (prev) => (prev ? updateCommentVoteInTree(prev, match, score, myVote) : prev)
    );
    queryClient.setQueriesData<UserProfileData>(
      { queryKey: ["profile"] },
      (prev) => {
        if (!prev) return prev;
        let changed = false;
        const comments = prev.comments.map((c) => {
          const isMatch = c.id === id || (Boolean(apId) && c.apId === apId);
          if (!isMatch) return c;
          changed = true;
          return { ...c, score, myVote };
        });
        return changed ? { ...prev, comments } : prev;
      }
    );
    void queryClient.invalidateQueries({
      queryKey: ["post-comments"],
      refetchType: "none",
    });
    return;
  }

  queryClient.setQueriesData<InfiniteData<FeedPage>>(
    { queryKey: ["feed"] },
    (prev) => {
      if (!prev) return prev;
      let changed = false;
      const pages = prev.pages.map((page) => {
        const posts = updatePostInList(page.posts, match, score, myVote);
        if (posts === page.posts) return page;
        changed = true;
        return { ...page, posts };
      });
      return changed ? { ...prev, pages } : prev;
    }
  );
  queryClient.setQueriesData<UserProfileData>(
    { queryKey: ["profile"] },
    (prev) => {
      if (!prev) return prev;
      const posts = updatePostInList(prev.posts, match, score, myVote);
      return posts === prev.posts ? prev : { ...prev, posts };
    }
  );
  queryClient.setQueriesData<FeedPost[]>(
    { queryKey: ["search", "posts"] },
    (prev) => (prev ? updatePostInList(prev, match, score, myVote) : prev)
  );
  void queryClient.invalidateQueries({
    queryKey: ["feed"],
    refetchType: "none",
  });
}
