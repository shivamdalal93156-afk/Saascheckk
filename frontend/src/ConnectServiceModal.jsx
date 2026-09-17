import { useState } from "react";
import { X } from "lucide-react";
import { PROVIDERS } from "./providers";
import "./connect-service.css";

/*
  Two-step connect flow:
  1. ConnectServiceModal — grid of ONLY the providers SaaSCheck's backend
     actually supports (see providers.js). Clicking a tile opens step 2.
  2. ProviderConnectModal — provider-specific form built from that
     provider's field config, with a real "get your key" link and the
     standard 3-step instruction pattern.

  Logos are fetched live from Simple Icons (cdn.simpleicons.org) — a
  CC0-licensed, community-maintained set of real brand marks in their
  original brand colors. Not custom-drawn, not placeholder shapes.

  USAGE:
    <ConnectServiceModal
      open={showConnectModal}
      onClose={() => setShowConnectModal(false)}
      onSubmit={(providerId, formValues) => { ...call POST /api/integrations... }}
    />
*/

import { siAnthropic, siGithub, siDatadog, siMistralai, siVercel } from "simple-icons";

const BRAND_FALLBACKS = {
  openai: {
    title: "OpenAI",
    hex: "412991",
    path: "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"
  },
  twilio: {
    title: "Twilio",
    hex: "F22F46",
    path: "M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.138 17.585c-.443 1.25-1.218 2.024-2.467 2.467-1.127.404-3.327.404-4.453 0-1.25-.443-2.024-1.218-2.467-2.467-.404-1.127-.404-3.327 0-4.453.443-1.25 1.218-2.024 2.467-2.467 1.127-.404 3.327-.404 4.453 0 1.25.443 2.024 1.218 2.467 2.467.404 1.127.404 3.327 0 4.453z"
  }
};

function ProviderLogo({ slug, size = 28 }) {
  let icon = null;
  if (slug === "openai") icon = BRAND_FALLBACKS.openai;
  else if (slug === "twilio") icon = BRAND_FALLBACKS.twilio;
  else if (slug === "anthropic") icon = siAnthropic;
  else if (slug === "github") icon = siGithub;
  else if (slug === "datadog") icon = siDatadog;
  else if (slug === "mistralai") icon = siMistralai;
  else if (slug === "vercel") icon = siVercel;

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
  
  // If the icon is very dark, invert it in dark mode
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

function ProviderConnectModal({ provider, onClose, onSubmit }) {
  const initialValues = Object.fromEntries(
    provider.fields.map((f) => [f.name, f.default || ""])
  );
  const [values, setValues] = useState(initialValues);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const setField = (name, val) => setValues((v) => ({ ...v, [name]: val }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(provider.id, values);
      onClose();
    } catch (err) {
      setError(err.message || "Couldn't connect. Check your credentials and try again.");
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
            <ProviderLogo slug={provider.logoSlug} size={40} />
          </div>
          <h2 className="csm-title">Connect {provider.name}</h2>

          <form onSubmit={handleSubmit} className="csm-form">
            {provider.fields.map((f) => (
              <div className="csm-field" key={f.name}>
                <label>{f.label}</label>
                {f.type === "select" ? (
                  <select
                    value={values[f.name]}
                    onChange={(e) => setField(f.name, e.target.value)}
                    required
                  >
                    <option value="" disabled>
                      Select {f.label.toLowerCase()}
                    </option>
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={f.type || "text"}
                    placeholder={f.placeholder}
                    value={values[f.name]}
                    onChange={(e) => setField(f.name, e.target.value)}
                    required
                  />
                )}
              </div>
            ))}

            {error && <p className="csm-error">{error}</p>}

            <div className="csm-form-actions">
              <button type="submit" className="btn-primary" disabled={submitting}>
                {submitting ? "Connecting…" : "Connect API Key"}
              </button>
              <button type="button" className="btn-secondary" onClick={onClose}>
                Cancel
              </button>
            </div>
          </form>
        </div>

        <div className="csm-panel-right">
          <ol className="csm-steps">
            <li>
              <strong>Get your API key</strong>
              <ul>
                <li>
                  Go to{" "}
                  <a href={provider.apiKeyUrl} target="_blank" rel="noreferrer">
                    {provider.apiKeyUrlLabel}
                  </a>
                </li>
                <li>Create or locate your key</li>
                <li>Copy it — you'll paste it in the next step</li>
              </ul>
            </li>
            <li>
              <strong>Paste your key</strong>
              <ul>
                <li>We use it only to read usage and cost data</li>
                <li>It's encrypted and never stored in plain text</li>
              </ul>
            </li>
            <li>
              <strong>Confirm and connect</strong>
              <ul>
                <li>Click Connect to start syncing automatically</li>
              </ul>
            </li>
          </ol>
          {provider.note && <p className="csm-note">{provider.note}</p>}
        </div>
      </div>
    </div>
  );
}

export default function ConnectServiceModal({ open, onClose, onSubmit }) {
  const [selectedProvider, setSelectedProvider] = useState(null);

  if (!open) return null;

  if (selectedProvider) {
    return (
      <ProviderConnectModal
        provider={selectedProvider}
        onClose={() => setSelectedProvider(null)}
        onSubmit={onSubmit}
      />
    );
  }

  return (
    <div className="csm-overlay" onClick={onClose}>
      <div className="csm-panel csm-panel-grid" onClick={(e) => e.stopPropagation()}>
        <button className="csm-close" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
        <h2 className="csm-title csm-title-center">Connect a new service</h2>
        <p className="csm-subtitle">
          Choose the provider you want to track. You can add more anytime.
        </p>

        <div className="csm-grid">
          {PROVIDERS.map((p) => (
            <button
              key={p.id}
              className="csm-tile"
              onClick={() => setSelectedProvider(p)}
            >
              <ProviderLogo slug={p.logoSlug} />
              <span>{p.name}</span>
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
