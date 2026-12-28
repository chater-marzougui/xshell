import { expect, test } from "vitest";
import { describeNews, pickRepo, visibleNews, type RepoNews } from "./gitNews";

const repo = (name: string) => ({ path: `/p/${name}`, name });
const news = (over: Partial<RepoNews> = {}): RepoNews => ({ repo: "/p/web", project: "/p", label: "web", branch: "main", upstream: "origin/main", commit: "c1", ahead: 0, behind: 2, subjects: ["b", "a"], ...over });

test("opens the repository picked last, else the first with changes", () => {
  const repos = [repo("api"), repo("web")];
  expect(pickRepo(repos, {}, "/p/web")?.name).toBe("web");
  expect(pickRepo(repos, { "/p/web": 3 }, "/p/gone")?.name).toBe("web");
  expect(pickRepo(repos, {}, null)?.name).toBe("api");
  expect(pickRepo([], {}, null)).toBeUndefined();
});
test("says how much is new", () => {
  expect(describeNews(news())).toBe("2 new commits on origin/main");
  expect(describeNews(news({ behind: 1 }))).toBe("1 new commit on origin/main");
});
test("not shown again after Later, until there is more", () => {
  expect(visibleNews([news()], { "/p/web": "c1" }, [])).toEqual([]);
  expect(visibleNews([news({ commit: "c2" })], { "/p/web": "c1" }, [])).toHaveLength(1);
});
test("waits while an agent works in the project", () => {
  expect(visibleNews([news()], {}, ["/P"])).toEqual([]);
  expect(visibleNews([news()], {}, ["/other"])).toHaveLength(1);
});
