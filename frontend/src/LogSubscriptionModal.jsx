import { useState, useEffect } from "react";
import { X, Plus } from "lucide-react";
import { SUBSCRIPTION_TOOLS } from "./subscriptionTools";
import "./connect-service.css";

/*
  SaaS subscription logging — reuses the same visual grid pattern as
  ConnectServiceModal, but this is NOT an API connection. It's a manual
  cost entry: pick a tool -> enter start date, billing cycle, price.
  Maps to the existing manual_spend table/endpoint.

  IMPORTANT — backend verification needed before wiring:
  manual_spend's provider dropdown currently only showed AI providers
  (glm, deepseek, kimi, cohere) in the old UI, which suggests the backend
  might expect a constrained enum, not free text. CONFIRM whether
  POST /api/manual-spend accepts an arbitrary provider string (e.g. "notion",
  "figma") before wiring this in for real — if it's enum-constrained, the
  backend needs a small change first (or a separate subscriptions table).

  USAGE:
    <LogSubscriptionModal
      open={showSubModal}
      onClose={() => setShowSubModal(false)}
      onSubmit={(toolId, formValues) => { ...call POST /api/manual-spend... }}
    />
*/

import {
  siNotion, siFigma, siZoom, siDropbox, siAsana,
  siLinear, siZapier, siHubspot, siMiro, siLoom,
  siAirtable, siTrello
} from "simple-icons";

const BRAND_FALLBACKS = {
  slack: {
    title: "Slack",
    hex: "4A154B",
    path: "M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zM18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312zM15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z"
  },
  canva: {
    title: "Canva",
    hex: "00C4CC",
    path: "M12.0003 0C5.3725 0 0 5.3725 0 12c0 6.6275 5.3725 12 12.0003 12C18.6276 24 24 18.6275 24 12 24 5.3725 18.6276 0 12.0003 0zm4.5682 17.6536c-.3287.414-1.2826.966-2.5852.966-2.3184 0-4.0159-1.4628-4.0159-4.3056 0-3.036 1.7664-4.876 4.3516-4.876.8188 0 1.418.1564 1.7756.322v1.5456c-.3576-.1756-.9108-.3496-1.5548-.3496-1.4076 0-2.3616 1.1684-2.3616 2.898 0 1.8308.874 2.875 2.162 2.875.874 0 1.5456-.4736 1.702-.7084v1.6276zM18.804 18.2396l-2.0792-3.3488c-.1472-.2484-.2392-.3772-.3496-.5474-.184.23-.3404.4232-.506.6072l-1.9228 2.0608c-.2852.3036-.5704.5612-1.0028.8464h2.1528l.8464-1.3892 1.5916 2.7716h2.268z"
  }
};

function ToolLogo({ slug, size = 28 }) {
  if (!slug) {
    return (
      <div className="csm-other-icon" style={{ width: size, height: size }}>
        <Plus size={size * 0.6} />
      </div>
    );
  }

  let icon = null;
  if (slug === "notion") icon = siNotion;
  else if (slug === "slack") icon = BRAND_FALLBACKS.slack;
  else if (slug === "figma") icon = siFigma;
  else if (slug === "canva") icon = BRAND_FALLBACKS.canva;
  else if (slug === "zoom") icon = siZoom;
  else if (slug === "dropbox") icon = siDropbox;
  else if (slug === "asana") icon = siAsana;
  else if (slug === "linear") icon = siLinear;
  else if (slug === "zapier") icon = siZapier;
  else if (slug === "hubspot") icon = siHubspot;
  else if (slug === "miro") icon = siMiro;
  else if (slug === "loom") icon = siLoom;
  else if (slug === "airtable") icon = siAirtable;
  else if (slug === "trello") icon = siTrello;

  if (!icon) {
    return (
      <div 
        style={{ width: size, height: size }}
        className="rounded-full bg-border flex items-center justify-center text-[10px] font-bold text-foreground"
      >
        {slug ? slug.slice(0, 2).toUpperCase() : "?"}
      </div>
    );
  }

  // Calculate perceived luminance to handle extremely dark icons in dark mode
  const r = parseInt(icon.hex.slice(0, 2), 16) / 255;
  const g = parseInt(icon.hex.slice(2, 4), 16) / 255;
  const b = parseInt(icon.hex.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  
  // If the icon is very dark (like Notion or Miro), invert it in dark mode
  const needsInvertInDarkMode = luminance < 0.1;

  return (
    <svg
      role="img"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={`#${icon.hex}`}
      style={{ display: "inline-block", verticalAlign: "middle" }}
      className={needsInvertInDarkMode ? "csm-invert-dark" : ""}
    >
      <title>{icon.title}</title>
      <path d={icon.path} />
    </svg>
  );
}

function SubscriptionForm({ tool, onClose, onSubmit }) {
  const isOther = tool.id === "other";
  const [values, setValues] = useState({
    name: isOther ? "" : tool.name,
    startDate: "",
    billingCycle: "monthly",
    price: "",
    notes: "",
    assignee_value: "",
    assignee_type: "user",
    assignee_id: ""
  });
  const [assignmentOptions, setAssignmentOptions] = useState({ people: [], teams: [] });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const setField = (name, val) => setValues((v) => ({ ...v, [name]: val }));

  useEffect(() => {
    const token = localStorage.getItem('saascheck_token');
    if (token) {
      fetch('/api/members/assignee-options', {
        headers: { 'Authorization': `Bearer ${token}` }
      })
        .then(res => res.json())
        .then(data => setAssignmentOptions(data || { people: [], teams: [] }))
        .catch(err => console.error('Error fetching assignee options:', err));
    }
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(tool.id, values);
      onClose();
    } catch (err) {
      setError(err.message || "Couldn't log this subscription. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="csm-overlay" onClick={onClose}>
      <div className="csm-panel csm-panel-split" onClick={(e) => e.stopPropagation()}>
        <button className="csm-close" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>

        <div className="csm-panel-left">
          <div className="csm-provider-logo-wrap">
            <ToolLogo slug={tool.logoSlug} size={40} />
          </div>
          <h2 className="csm-title">
            {isOther ? "Log a subscription" : `Log ${tool.name}`}
          </h2>

          <form onSubmit={handleSubmit} className="csm-form">
            {isOther && (
              <div className="csm-field">
                <label>Tool name</label>
                <input
                  type="text"
                  placeholder="e.g. Cursor, Linear, Segment"
                  value={values.name}
                  onChange={(e) => setField("name", e.target.value)}
                  required
                />
              </div>
            )}
            <div className="csm-field">
              <label>Start date</label>
              <input
                type="date"
                value={values.startDate}
                onChange={(e) => setField("startDate", e.target.value)}
                required
              />
            </div>
            <div className="csm-field">
              <label>Billing cycle</label>
              <select
                value={values.billingCycle}
                onChange={(e) => setField("billingCycle", e.target.value)}
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div className="csm-field">
              <label>Price (USD)</label>
              <input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={values.price}
                onChange={(e) => setField("price", e.target.value)}
                required
              />
            </div>
            <div className="csm-field">
              <label>Assign to (optional)</label>
              <select
                value={values.assignee_value || ""}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setField("assignee_value", "");
                    setField("assignee_type", "user");
                    setField("assignee_id", "");
                  } else {
                    const [type, id] = val.split(":");
                    setField("assignee_value", val);
                    setField("assignee_type", type);
                    setField("assignee_id", id);
                  }
                }}
                className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="">Unassigned</option>
                {assignmentOptions.people && assignmentOptions.people.length > 0 && (
                  <optgroup label="People">
                    {assignmentOptions.people.map(p => (
                      <option key={`user:${p.id}`} value={`user:${p.id}`}>
                        {p.name} ({p.email})
                      </option>
                    ))}
                  </optgroup>
                )}
                {assignmentOptions.teams && assignmentOptions.teams.length > 0 && (
                  <optgroup label="Teams">
                    {assignmentOptions.teams.map(t => (
                      <option key={`team:${t.id}`} value={`team:${t.id}`}>
                        {t.name} (Team)
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            <div className="csm-field">
              <label>Notes (optional)</label>
              <input
                type="text"
                placeholder="e.g. team plan, 12 seats"
                value={values.notes}
                onChange={(e) => setField("notes", e.target.value)}
              />
            </div>

            {error && <p className="csm-error">{error}</p>}

            <div className="csm-form-actions">
              <button type="submit" className="btn-primary" disabled={submitting}>
                {submitting ? "Saving…" : "Log subscription"}
              </button>
              <button type="button" className="btn-secondary" onClick={onClose}>
                Cancel
              </button>
            </div>
          </form>
        </div>

        <div className="csm-panel-right">
          <p className="csm-note" style={{ marginTop: 0 }}>
            This is a manual cost entry, not a live API connection — SaaSCheck
            doesn't fetch this automatically, so keep it updated if the price
            or plan changes.
          </p>
          {tool.manageUrl && (
            <p style={{ fontSize: "13px" }}>
              <a href={tool.manageUrl} target="_blank" rel="noreferrer">
                Open {tool.name} billing settings ↗
              </a>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function LogSubscriptionModal({ open, onClose, onSubmit }) {
  const [selectedTool, setSelectedTool] = useState(null);

  if (!open) return null;

  if (selectedTool) {
    return (
      <SubscriptionForm
        tool={selectedTool}
        onClose={() => setSelectedTool(null)}
        onSubmit={onSubmit}
      />
    );
  }

  return (
    <div className="csm-overlay csm-sub-modal" onClick={onClose}>
      <div className="csm-panel csm-panel-grid" onClick={(e) => e.stopPropagation()}>
        <button className="csm-close" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
        <h2 className="csm-title csm-title-center">Log a SaaS subscription</h2>
        <p className="csm-subtitle">
          Pick a tool, or choose Other to log anything not listed.
        </p>

        <div className="csm-grid">
          {SUBSCRIPTION_TOOLS.map((t) => (
            <button
              key={t.id}
              className="csm-tile"
              onClick={() => setSelectedTool(t)}
            >
              <ToolLogo slug={t.logoSlug} />
              <span>{t.name}</span>
            </button>
          ))}
        </div>

        <button className="btn-secondary csm-cancel-full" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
