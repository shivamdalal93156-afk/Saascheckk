// SaaSCheck — supported provider configs
// Logos: served live from Simple Icons CDN (cdn.simpleicons.org), CC0-licensed,
// authentic brand marks in original brand color — NOT placeholder/fake icons.
// Only providers SaaSCheck's backend actually supports are listed here.
// Do NOT add a provider here unless a matching backend validator exists
// (src/services/<provider>.js) — this list drives real connections, not a wishlist.

export const PROVIDERS = [
  {
    id: "openai",
    name: "OpenAI",
    logoSlug: "openai",
    keyType: "admin",
    apiKeyUrl: "https://platform.openai.com/settings/organization/admin-keys",
    apiKeyUrlLabel: "OpenAI Admin Keys",
    fields: [
      { name: "name", label: "Integration Name", default: "My OpenAI" },
      {
        name: "adminKey",
        label: "Admin key",
        type: "password",
        placeholder: "sk-admin-...",
      },
    ],
    note: "Requires an Organization Admin API key (starts with 'sk-admin-') with read permissions for usage and costs. Standard project keys ('sk-proj-') cannot read organization billing data.",
  },
  {
    id: "anthropic",
    name: "Anthropic (Claude)",
    logoSlug: "anthropic",
    keyType: "admin",
    apiKeyUrl: "https://console.anthropic.com/settings/keys",
    apiKeyUrlLabel: "Anthropic Console",
    fields: [
      { name: "name", label: "Integration Name", default: "My Anthropic (Claude)" },
      {
        name: "adminKey",
        label: "Admin key",
        type: "password",
        placeholder: "sk-ant-admin...",
      },
    ],
    note: "Console orgs: any admin can create this key. Enterprise orgs: only the primary owner can create it, and must select the read:analytics scope.",
  },
  {
    id: "github",
    name: "GitHub",
    logoSlug: "github",
    keyType: "pat",
    apiKeyUrl: "https://github.com/settings/tokens",
    apiKeyUrlLabel: "GitHub Token Settings",
    fields: [
      { name: "name", label: "Integration Name", default: "My GitHub" },
      {
        name: "pat",
        label: "Personal Access Token",
        type: "password",
        placeholder: "github_pat_... or ghp_...",
      },
      {
        name: "orgName",
        label: "Organization Name",
        type: "text",
        placeholder: "your-org-slug",
      },
    ],
    note: "Requires a Fine-Grained PAT with Organization 'Administration: read' permission, or a Classic PAT with 'read:org' scope. Authenticated user must be an Org Owner or Billing Manager.",
  },
  {
    id: "twilio",
    name: "Twilio",
    logoSlug: "twilio",
    keyType: "sid_token",
    apiKeyUrl: "https://console.twilio.com",
    apiKeyUrlLabel: "Twilio Console",
    fields: [
      { name: "name", label: "Integration Name", default: "My Twilio" },
      {
        name: "accountSid",
        label: "Account SID",
        type: "text",
        placeholder: "AC...",
      },
      {
        name: "authToken",
        label: "Auth Token",
        type: "password",
        placeholder: "Enter Auth Token",
      },
    ],
    note: "Find your Account SID and Auth Token on your Twilio Console dashboard under Account Info.",
  },
  {
    id: "datadog",
    name: "Datadog",
    logoSlug: "datadog",
    keyType: "api_app",
    apiKeyUrl: "https://app.datadoghq.com/organization-settings/api-keys",
    apiKeyUrlLabel: "Datadog API Keys",
    fields: [
      { name: "name", label: "Integration Name", default: "My Datadog" },
      {
        name: "apiKey",
        label: "API Key",
        type: "password",
        placeholder: "Enter API Key",
      },
      {
        name: "appKey",
        label: "Application Key",
        type: "password",
        placeholder: "Enter Application Key",
      },
      {
        name: "region",
        label: "Region",
        type: "select",
        options: [
          { value: "us", label: "US1 (api.datadoghq.com)" },
          { value: "us3", label: "US3 (us3.datadoghq.com)" },
          { value: "us5", label: "US5 (us5.datadoghq.com)" },
          { value: "eu", label: "EU (datadoghq.eu)" },
          { value: "ap1", label: "AP1 (ap1.datadoghq.com)" },
          { value: "gov", label: "Gov (ddog-gov.com)" },
        ],
      },
    ],
    note: "Application Key requires 'usage_read' permission for metrics. For dollar cost ingestion, Datadog requires a Parent-Level organization with 'billing_read' permission.",
  },
  {
    id: "mistral",
    name: "Mistral AI",
    logoSlug: "mistralai",
    keyType: "admin",
    apiKeyUrl: "https://console.mistral.ai/api-keys",
    apiKeyUrlLabel: "Mistral Console",
    fields: [
      { name: "name", label: "Integration Name", default: "My Mistral" },
      {
        name: "adminKey",
        label: "Admin API key",
        type: "password",
        placeholder: "Enter Admin key",
      },
    ],
    note: "NOTE: Mistral does not publish a public programmatic usage or billing API for standard API keys. Automated sync is currently blocked pending Enterprise documentation.",
  },
  {
    id: "vercel",
    name: "Vercel",
    logoSlug: "vercel",
    keyType: "token_team",
    apiKeyUrl: "https://vercel.com/account/tokens",
    apiKeyUrlLabel: "Vercel Dashboard",
    fields: [
      { name: "name", label: "Integration Name", default: "My Vercel" },
      {
        name: "accessToken",
        label: "Access Token",
        type: "password",
        placeholder: "Enter Access Token",
      },
      {
        name: "teamId",
        label: "Team ID",
        type: "text",
        placeholder: "team_...",
      },
    ],
    note: "Billing API requires a Pro or Enterprise team — Hobby accounts can't fetch programmatic cost data.",
  },
];
