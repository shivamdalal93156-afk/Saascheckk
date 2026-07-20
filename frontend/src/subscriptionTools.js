// SaaSCheck — common SaaS subscription tools for manual spend logging.
// Unlike providers.js (API-connected, backend-validated), these are NOT API
// integrations — this is manual cost logging (start date + billing cycle +
// price), maps to the existing manual_spend table/endpoint.
// Logos: same Simple Icons CDN pattern as ConnectServiceModal.
// manageUrl: best-effort link to that tool's billing/account settings page —
// several of these are account-specific and may redirect once logged in, but
// verify a few spot-checks before shipping (not all confirmed live).

export const SUBSCRIPTION_TOOLS = [
  { id: "notion", name: "Notion", logoSlug: "notion", manageUrl: "https://www.notion.so/my-account" },
  { id: "slack", name: "Slack", logoSlug: "slack", manageUrl: "https://my.slack.com/subscriptions" },
  { id: "figma", name: "Figma", logoSlug: "figma", manageUrl: "https://www.figma.com/billing" },
  { id: "canva", name: "Canva", logoSlug: "canva", manageUrl: "https://www.canva.com/settings/billing" },
  { id: "zoom", name: "Zoom", logoSlug: "zoom", manageUrl: "https://zoom.us/billing" },
  { id: "dropbox", name: "Dropbox", logoSlug: "dropbox", manageUrl: "https://www.dropbox.com/account/billing" },
  { id: "asana", name: "Asana", logoSlug: "asana", manageUrl: "https://app.asana.com/-/billing" },
  { id: "linear", name: "Linear", logoSlug: "linear", manageUrl: "https://linear.app/settings/billing" },
  { id: "zapier", name: "Zapier", logoSlug: "zapier", manageUrl: "https://zapier.com/app/settings/billing" },
  { id: "hubspot", name: "HubSpot", logoSlug: "hubspot", manageUrl: "https://app.hubspot.com/billing" },
  { id: "miro", name: "Miro", logoSlug: "miro", manageUrl: "https://miro.com/app/settings/billing/" },
  { id: "loom", name: "Loom", logoSlug: "loom", manageUrl: "https://www.loom.com/settings/billing" },
  { id: "airtable", name: "Airtable", logoSlug: "airtable", manageUrl: "https://airtable.com/billing" },
  { id: "trello", name: "Trello", logoSlug: "trello", manageUrl: "https://trello.com/subscription" },
  {
    id: "other",
    name: "Other",
    logoSlug: null, // rendered with a generic "+" icon instead of a brand logo
    manageUrl: null,
  },
];
