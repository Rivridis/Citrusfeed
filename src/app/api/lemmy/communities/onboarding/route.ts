import { NextRequest, NextResponse } from "next/server";
import { getOnboardingCommunities } from "@/lib/lemmy/client";

export async function GET(request: NextRequest) {
  try {
    const topicsParam = request.nextUrl.searchParams.get("topics");
    const topicSlugs = topicsParam
      ? topicsParam
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      : undefined;

    const topics = await getOnboardingCommunities(topicSlugs);
    return NextResponse.json({ topics });
  } catch {
    return NextResponse.json(
      { error: "Could not load community recommendations." },
      { status: 502 }
    );
  }
}
