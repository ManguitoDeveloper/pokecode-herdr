const LIST_FIELDS = `
        id
        number
        title
        url
        isDraft
        createdAt
        updatedAt
        additions
        deletions
        changedFiles
        reviewDecision
        repository { name nameWithOwner }
        author { login }
        reviewRequests(first: 20) {
          nodes { requestedReviewer { __typename ... on User { login } ... on Team { name } } }
        }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;

export const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 100;

const listQuery = (limit) => `query PullRequestList($needsReview: String!, $yours: String!) {
  needsReview: search(query: $needsReview, type: ISSUE, first: ${limit}) {
    issueCount
    nodes {
      ... on PullRequest {${LIST_FIELDS}
      }
    }
  }
  yours: search(query: $yours, type: ISSUE, first: ${limit}) {
    issueCount
    nodes {
      ... on PullRequest {${LIST_FIELDS}
      }
    }
  }
}`;

/** @public */
export const DETAIL_QUERY = `query PullRequestDetail($id: ID!) {
  node(id: $id) {
    ... on PullRequest {
      id
      number
      title
      url
      isDraft
      body
      createdAt
      updatedAt
      additions
      deletions
      changedFiles
      reviewDecision
      baseRefName
      headRefName
      repository { name nameWithOwner }
      author { login }
      files(first: 100) { nodes { path additions deletions changeType } }
      commits(last: 1) {
        nodes {
          commit {
            statusCheckRollup {
              state
              contexts(first: 50) {
                nodes {
                  __typename
                  ... on CheckRun { name status conclusion detailsUrl }
                  ... on StatusContext { context state targetUrl }
                }
              }
            }
          }
        }
      }
      reviews(last: 20) { nodes { author { login } state submittedAt } }
      reviewRequests(first: 20) {
        nodes { requestedReviewer { __typename ... on User { login } ... on Team { name } } }
      }
    }
  }
}`;

/** @public */
export const LIST_QUERY = listQuery(DEFAULT_LIST_LIMIT);

const REVIEW_MUTATION = `mutation AddPullRequestReview($id: ID!, $event: PullRequestReviewEvent!, $body: String!) {
  addPullRequestReview(input: { pullRequestId: $id, event: $event, body: $body }) {
    pullRequestReview { id state }
  }
}`;

export const SECTIONS = ["needsReview", "yours"];

export const SEARCHES = {
  needsReview: "is:pr is:open archived:false review-requested:@me",
  yours: "is:pr is:open archived:false author:@me",
};

const CI_BY_ROLLUP = {
  SUCCESS: "SUCCESS",
  FAILURE: "FAILURE",
  ERROR: "FAILURE",
  PENDING: "PENDING",
  EXPECTED: "PENDING",
};

const CHANGE_LETTERS = {
  MODIFIED: "M",
  ADDED: "A",
  DELETED: "D",
  RENAMED: "R",
  COPIED: "C",
  CHANGED: "T",
};

const FAILING_CONCLUSIONS = [
  "FAILURE",
  "TIMED_OUT",
  "CANCELLED",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
  "STALE",
  "ERROR",
];
const STATUS_STATES = {
  SUCCESS: "pass",
  FAILURE: "fail",
  ERROR: "fail",
  PENDING: "pending",
  EXPECTED: "pending",
};
const GHOST = "ghost";

export function listLimitOf(value) {
  if (!Number.isInteger(value) || value < 1) return DEFAULT_LIST_LIMIT;
  return Math.min(value, MAX_LIST_LIMIT);
}

export function searchOf(queries, name) {
  const custom = queries?.[name];
  if (typeof custom === "string" && custom.trim() !== "") return custom.trim();
  return SEARCHES[name];
}

/** @param {{ queries?: any, listLimit?: any }} [options] */
export function listArgv({ queries, listLimit } = {}) {
  const fields = SECTIONS.flatMap((name) => ["-f", `${name}=${searchOf(queries, name)}`]);
  return ["api", "graphql", "-f", `query=${listQuery(listLimitOf(listLimit))}`, ...fields];
}

export function detailArgv(id) {
  return ["api", "graphql", "-f", `query=${DETAIL_QUERY}`, "-f", `id=${id}`];
}

export function reviewArgv(id, event, body) {
  return [
    "api",
    "graphql",
    "-f",
    `query=${REVIEW_MUTATION}`,
    "-f",
    `id=${id}`,
    "-f",
    `event=${event}`,
    "-f",
    `body=${body}`,
  ];
}

export function dexNo(number) {
  return `No.${String(number).padStart(3, "0")}`;
}

/** @public */
export function ciState(rollup) {
  return CI_BY_ROLLUP[rollup?.state] ?? "NONE";
}

function rollupOf(node) {
  return node.commits?.nodes?.[0]?.commit?.statusCheckRollup ?? null;
}

function requestedNames(node) {
  return (node.reviewRequests?.nodes ?? [])
    .map((request) => request.requestedReviewer?.login ?? request.requestedReviewer?.name)
    .filter(Boolean);
}

function byUpdatedDesc(left, right) {
  if (left.updatedAt === right.updatedAt) return 0;
  return left.updatedAt < right.updatedAt ? 1 : -1;
}

function listRow(node) {
  return {
    id: node.id,
    repo: node.repository?.name ?? "",
    number: node.number,
    dexNo: dexNo(node.number),
    title: node.title ?? "",
    url: node.url ?? "",
    draft: node.isDraft === true,
    ci: ciState(rollupOf(node)),
    decision: node.reviewDecision ?? null,
    requested: requestedNames(node),
    updatedAt: node.updatedAt ?? "",
    additions: node.additions ?? 0,
    deletions: node.deletions ?? 0,
    changedFiles: node.changedFiles ?? 0,
  };
}

export function mapList(response) {
  const rows = [];
  for (const section of SECTIONS) {
    const nodes = response?.data?.[section]?.nodes ?? [];
    const mapped = nodes
      .filter((node) => node && node.id && Number.isInteger(node.number))
      .map((node) => ({ ...listRow(node), section }))
      .sort(byUpdatedDesc);
    rows.push(...mapped);
  }
  return rows;
}

function checkState(context) {
  if (context.__typename === "StatusContext") return STATUS_STATES[context.state] ?? "pending";
  if (context.status !== "COMPLETED" || !context.conclusion) return "pending";
  if (FAILING_CONCLUSIONS.includes(context.conclusion)) return "fail";
  return "pass";
}

function mapCheck(context) {
  return {
    name: context.name ?? context.context ?? "",
    state: checkState(context),
    conclusion: context.conclusion ?? context.state ?? null,
    url: context.detailsUrl ?? context.targetUrl ?? "",
  };
}

function mapReview(review) {
  return {
    author: review.author?.login ?? GHOST,
    state: review.state,
    submittedAt: review.submittedAt ?? "",
  };
}

function mapFile(file) {
  return {
    path: file.path,
    additions: file.additions ?? 0,
    deletions: file.deletions ?? 0,
    changeType: file.changeType,
    letter: CHANGE_LETTERS[file.changeType] ?? "M",
  };
}

function bySubmittedDesc(left, right) {
  if (left.submittedAt === right.submittedAt) return 0;
  return left.submittedAt < right.submittedAt ? 1 : -1;
}

export function mapDetail(response) {
  const node = response?.data?.node;
  if (!node || !node.id) return { info: null, files: [], checks: [], reviews: [] };
  const rollup = rollupOf(node);
  const info = {
    ...listRow(node),
    repoFull: node.repository?.nameWithOwner ?? "",
    body: node.body ?? "",
    author: node.author?.login ?? GHOST,
    base: node.baseRefName ?? "",
    head: node.headRefName ?? "",
    createdAt: node.createdAt ?? "",
  };
  return {
    info,
    files: (node.files?.nodes ?? []).map(mapFile),
    checks: (rollup?.contexts?.nodes ?? []).map(mapCheck),
    reviews: (node.reviews?.nodes ?? []).map(mapReview).sort(bySubmittedDesc),
  };
}
