// PR queue: your open GitHub PRs (from the `gh` CLI, signed in) split into "needs you" and "waiting".
// Needs you: changes requested, unanswered human review comments, open Copilot findings,
// a pending Chromatic baseline, failing CI, or approved and not yet merged.
//
// Optional settings in data/woa-prs.json:
//   {
//     "skipOwners": ["my-personal-account"],          repos owned by these are left out
//     "ignoredReviewers": ["some-bot", "snyk-.*"],    reviewers whose comments don't need an answer (regexes)
//     "ignoredChecks": ["^lint-advisory$"]            checks whose failures don't count (regexes)
//   }
// Logins ending in [bot] never need an answer anyway.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, window, appHome, readTextFile } from "herdr";

const REFRESH_MILLISECONDS = 180000;
const SIX_MONTHS_MILLISECONDS = 183 * 24 * 60 * 60 * 1000;
const COPILOT_NAME = "copilot-pull-request-reviewer";
const BUILT_IN_IGNORED_REVIEWERS = ["github-actions", "chromatic-com"];

// Checks that don't count as "CI failing": Chromatic reports its own reason (baselines to accept), and
// "... Complete" jobs only gate on the others, so they fail whenever Chromatic or anything else does.
const BUILT_IN_IGNORED_CHECKS = ["chromatic", "complete", "^UI (Tests|Review)$"];

const baseName = (login) => (login ?? "").replace(/\[bot\]$/i, "");

// One case-insensitive pattern from a list of regex strings (bad ones are skipped); anchored ones match whole names.
function patternOf(sources, anchored) {
  const valid = sources.filter((source) => { try { new RegExp(source); return true; } catch { return false; } });
  if (!valid.length) return /$^/;
  return new RegExp(anchored ? `^(?:${valid.join("|")})$` : valid.join("|"), "i");
}

// The settings, with the built-in lists added. A missing or broken file means just the built-ins.
async function loadSettings() {
  let settings = {};
  try {
    const text = await readTextFile(`${appHome()}/data/woa-prs.json`);
    if (text) settings = JSON.parse(text) ?? {};
  } catch { settings = {}; }
  const list = (value) => (Array.isArray(value) ? value.map(String) : []);
  return {
    skipOwners: list(settings.skipOwners).map((owner) => owner.toLowerCase()),
    ignoredReviewers: patternOf([...BUILT_IN_IGNORED_REVIEWERS, ...list(settings.ignoredReviewers)], true),
    ignoredChecks: patternOf([...BUILT_IN_IGNORED_CHECKS, ...list(settings.ignoredChecks)], false),
  };
}

const isBot = (login, settings) => /\[bot\]$/i.test(login ?? "")
  || settings.ignoredReviewers.test(baseName(login))
  || baseName(login).toLowerCase() === COPILOT_NAME;

// Opens a link in the browser.
const openLink = (url) => exec(window()?.platform === "macos" ? "open" : "xdg-open", [url]).catch(() => {});

// Names of failed checks (each once), shortened to the last part of "workflow / job / step".
function failingChecks(detail, settings) {
  const names = (detail.statusCheckRollup ?? [])
    .filter((check) => {
      const name = check.name ?? check.context ?? "";
      if (settings.ignoredChecks.test(name)) return false;
      return check.__typename === "StatusContext"
        ? ["FAILURE", "ERROR"].includes(check.state)
        : ["FAILURE", "TIMED_OUT", "STARTUP_FAILURE"].includes(check.conclusion);
    })
    .map((check) => (check.name ?? check.context).split(" / ").pop());
  return [...new Set(names)];
}

// Why this PR needs you, or an empty list if it doesn't.
function reasonsFor(detail, me, settings) {
  const reasons = [];
  const reviews = detail.reviews ?? [];
  const comments = detail.comments ?? [];

  if (detail.reviewDecision === "CHANGES_REQUESTED") reasons.push("Changes requested");

  const lastAuthorActivity = Math.max(0, ...comments.filter((comment) => comment.author?.login === me).map((comment) => Date.parse(comment.createdAt) || 0));
  const unanswered = reviews.filter((review) => {
    const login = review.author?.login;
    return login && login !== me && !isBot(login, settings)
      && ["CHANGES_REQUESTED", "COMMENTED"].includes(review.state)
      && (Date.parse(review.submittedAt) || 0) > lastAuthorActivity;
  });
  if (unanswered.length && !reasons.length) reasons.push(`Unanswered review from ${unanswered[unanswered.length - 1].author.login}`);

  if (reviews.some((review) => baseName(review.author?.login).toLowerCase() === COPILOT_NAME && (review.body ?? "").includes("Open ("))) {
    reasons.push("Copilot has open findings");
  }

  if (comments.some((comment) => baseName(comment.author?.login).toLowerCase() === "chromatic-com"
    && /UI Tests need review|must be accepted as baseline/i.test(comment.body ?? ""))) {
    reasons.push("Chromatic baseline pending");
  }

  const failing = failingChecks(detail, settings);
  if (failing.length) reasons.push(failing.length === 1 ? `CI failing: ${failing[0]}` : `CI failing: ${failing[0]} +${failing.length - 1} more`);

  if (detail.reviewDecision === "APPROVED") reasons.push("Approved, ready to merge");
  return reasons;
}

function waitingReason(detail) {
  if (detail.reviewDecision === "REVIEW_REQUIRED" && !(detail.reviews ?? []).length) return "No reviews yet";
  return "Waiting on a reviewer";
}

const ago = (milliseconds) => {
  const minutes = Math.floor(milliseconds / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
};

export default class PullRequestQueue extends View {
  init(_props, cx) {
    this.queue = null;
    this.error = null;
    this.loading = false;
    this.updatedAt = 0;
    this.showDrafts = false;
    cx.timer.every(REFRESH_MILLISECONDS, (cx) => {
      if (window()?.visible === false) return;
      this.refresh(cx);
    });
    this.refresh(cx);
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.queue = await this.load();
        this.error = null;
        this.updatedAt = Date.now();
      } catch (error) {
        this.error = String(error?.message ?? error);
      }
      this.loading = false;
      cx.notify();
    });
  }

  async load() {
    const settings = await loadSettings();
    let identity;
    try {
      identity = await exec("gh", ["api", "user", "--jq", ".login"]);
    } catch {
      throw new Error("this panel needs the GitHub CLI (gh): https://cli.github.com");
    }
    if (identity.code !== 0 && /not found|no such file/i.test(identity.stderr ?? "")) throw new Error("this panel needs the GitHub CLI (gh): https://cli.github.com");
    if (identity.code !== 0) throw new Error("gh isn't signed in (run gh auth login)");
    const me = identity.stdout.trim();

    const search = await exec("gh", ["search", "prs", "--author", "@me", "--state", "open", "--limit", "50", "--json", "number,title,url,isDraft,repository,updatedAt"]);
    if (search.code !== 0) throw new Error(search.stderr.trim().split("\n")[0] || "gh search failed");

    const now = Date.now();
    const found = JSON.parse(search.stdout)
      .filter((pullRequest) => !settings.skipOwners.includes(pullRequest.repository.nameWithOwner.split("/")[0].toLowerCase()))
      .filter((pullRequest) => !(pullRequest.isDraft && now - Date.parse(pullRequest.updatedAt) > SIX_MONTHS_MILLISECONDS))
      .sort((first, second) => Date.parse(second.updatedAt) - Date.parse(first.updatedAt));

    const needs = [];
    const waiting = [];
    const drafts = [];
    await Promise.all(found.map(async (pullRequest) => {
      const item = { number: pullRequest.number, title: pullRequest.title, url: pullRequest.url, repository: pullRequest.repository.name, updatedAt: pullRequest.updatedAt };
      if (pullRequest.isDraft) { drafts.push(item); return; }
      const view = await exec("gh", ["pr", "view", String(pullRequest.number), "--repo", pullRequest.repository.nameWithOwner, "--json", "reviewDecision,reviews,comments,statusCheckRollup"]);
      if (view.code !== 0) { waiting.push({ ...item, subtitle: "Couldn't load reviews" }); return; }
      const detail = JSON.parse(view.stdout);
      const reasons = reasonsFor(detail, me, settings);
      if (reasons.length) needs.push({ ...item, subtitle: reasons.join(", ") });
      else waiting.push({ ...item, subtitle: waitingReason(detail) });
    }));

    const byRecent = (first, second) => Date.parse(second.updatedAt) - Date.parse(first.updatedAt);
    return { needs: needs.sort(byRecent), waiting: waiting.sort(byRecent), drafts: drafts.sort(byRecent) };
  }

  row(item, colour) {
    const t = theme();
    // Each PR is a bordered navy button, like a menu item.
    return v_flex()
      .id(`pr-${item.url}`)
      .flex_none()
      .mx(8)
      .mb(3)
      .px(8)
      .py(3)
      .gap(1)
      .border(1)
      .border_color("#6a6a9a")
      .bg(t.surface)
      .cursor_pointer()
      .hover((style) => style.bg(t.hover))
      .tooltip(item.title)
      .on_click(() => openLink(item.url))
      .child(div().text_size(13).text_color(t.foreground).truncate().child(`${item.repository}#${item.number} ${item.title}`))
      .child(div().text_size(11).text_color(colour).truncate().child(String(item.subtitle ?? "")));
  }

  section(label, items, colour, toggle, collapsed = false) {
    // A coloured bar per section: maroon for needs you, navy for the rest.
    const [fill, edge] = label === "Needs you" ? ["#700020", "#a1a1ae"] : ["#000064", "#a1a1ae"];
    return v_flex().flex_none().gap(1)
      .child(h_flex().id(`section-${label}`).mx(8).mt(8).mb(5).px(10).h(26).gap(8).items_center()
        .border(1).border_color(edge).bg(fill)
        .when(Boolean(toggle), (element) => element.cursor_pointer().on_click((_event, cx) => { toggle(); cx.notify(); }))
        .child(div().text_size(12).text_color("#ffffff").child(label))
        .child(div().text_size(12).text_color("#afafba").child(String(items.length))))
      .children(collapsed ? [] : items.map((item) => this.row(item, colour)));
  }

  render(_cx) {
    const t = theme();
    const queue = this.queue;
    // The panel heading is an orange bar, like a menu title.
    const header = h_flex().id("pr-header").mx(8).mt(10).mb(2).px(10).h(28).gap(8).items_center().cursor_pointer()
      .border(1).border_color("#ff7a0e").bg("#702010")
      .on_click((_event, cx) => this.refresh(cx))
      .tooltip("Refresh")
      .child(div().text_size(12).text_color("#ffffff").flex_1().child("Pull requests"))
      .child(div().text_size(11).text_color("#ffb070").child(this.loading ? "refreshing..." : this.updatedAt ? ago(Date.now() - this.updatedAt) : ""));

    let body;
    if (this.error && !queue) {
      body = div().px(12).py(8).text_size(12).text_color(t.dim).child(`Couldn't load: ${this.error}`);
    } else if (!queue) {
      body = div().px(12).py(8).text_size(12).text_color(t.dim).child("Loading...");
    } else if (!queue.needs.length && !queue.waiting.length && !queue.drafts.length) {
      body = div().px(12).py(8).text_size(12).text_color(t.dim).child("No open PRs");
    } else {
      body = v_flex().flex_none().gap(2)
        .when(queue.needs.length > 0, (element) => element.child(this.section("Needs you", queue.needs, t.accent)))
        .when(queue.waiting.length > 0, (element) => element.child(this.section("Waiting", queue.waiting, t.muted)))
        .when(queue.drafts.length > 0, (element) => element.child(
          this.section("Drafts", queue.drafts, t.dim, () => { this.showDrafts = !this.showDrafts; }, !this.showDrafts)));
    }

    return v_flex().id("pr-queue").size_full().min_h(0)
      .child(header)
      .child(v_flex().id("pr-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
  }
}
