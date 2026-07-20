import React, { useState, useEffect } from 'react';
import {
  Users,
  User,
  Key,
  Shield,
  PlusCircle,
  Mail,
  Loader2,
  CheckCircle2,
  RefreshCw,
  Layers,
  Copy,
  Check,
  UserPlus,
  FolderPlus
} from 'lucide-react';

export default function TeamMembersTab({ token }) {
  const [members, setMembers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Invite Member state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('developer');
  const [inviting, setInviting] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  // New Team state
  const [teamName, setTeamName] = useState('');
  const [creatingTeam, setCreatingTeam] = useState(false);

  const fetchDirectory = async () => {
    try {
      setError('');
      const res = await fetch('/api/members/assignments', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Failed to load member assignments directory.');
      const data = await res.json();
      setMembers(data.members || []);
      setTeams(data.teams || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDirectory();
  }, [token]);

  // Handle Send Invite
  const handleSendInvite = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) {
      setError('Please enter a valid email address.');
      return;
    }

    try {
      setInviting(true);
      setError('');
      setSuccessMsg('');
      const res = await fetch('/api/invites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate invite link.');

      setGeneratedInviteUrl(data.invite_url);
      setSuccessMsg(`Invite generated for ${inviteEmail.trim()}`);
      setInviteEmail('');
    } catch (err) {
      setError(err.message);
    } finally {
      setInviting(false);
    }
  };

  // Handle Create Team
  const handleCreateTeam = async (e) => {
    e.preventDefault();
    if (!teamName.trim()) {
      setError('Please enter a team name.');
      return;
    }

    try {
      setCreatingTeam(true);
      setError('');
      const res = await fetch('/api/teams', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ name: teamName.trim() })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to create team.');
      }

      setTeamName('');
      setSuccessMsg('Team created successfully!');
      fetchDirectory();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingTeam(false);
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  if (loading) {
    return (
      <div className="h-64 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <span className="text-xs text-muted-foreground">Loading members directory & team assignments...</span>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-6xl mx-auto">

      {/* Notifications */}
      {error && (
        <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs flex items-center gap-2 font-bold">
          <CheckCircle2 className="w-4 h-4" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Invite Modal Banner if invite generated */}
      {generatedInviteUrl && (
        <div className="p-4 rounded-xl bg-card border-2 border-primary/40 shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground flex items-center gap-2">
              <Mail className="w-4 h-4 text-primary" />
              <span>Invite Token Link Generated</span>
            </span>
            <button
              onClick={() => setGeneratedInviteUrl('')}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={generatedInviteUrl}
              className="flex-1 h-9 px-3 rounded-lg bg-background border border-border text-xs font-mono text-primary font-bold"
            />
            <button
              onClick={() => copyToClipboard(generatedInviteUrl)}
              className="h-9 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1.5"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'Copied Link' : 'Copy Link'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TOP CONTROLS: Invite Member & Create Team forms */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

        {/* Invite Member */}
        <div className="bg-card border border-border rounded-xl p-5 shadow-md space-y-4">
          <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-primary" />
            <span>Invite Team Member</span>
          </h4>
          <form onSubmit={handleSendInvite} className="space-y-3">
            <input
              type="email"
              placeholder="Developer or admin email address"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary"
            />
            <div className="flex items-center gap-3">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="flex-1 h-9 px-3 rounded-lg bg-background border border-border text-xs font-semibold focus:outline-none focus:border-primary"
              >
                <option value="developer">Developer Role</option>
                <option value="admin">Admin Role</option>
              </select>
              <button
                type="submit"
                disabled={inviting}
                className="h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
              >
                {inviting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlusCircle className="w-3.5 h-3.5" />}
                <span>{inviting ? 'Generating...' : 'Send Invite'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* Create Team */}
        <div className="bg-card border border-border rounded-xl p-5 shadow-md space-y-4">
          <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-primary" />
            <span>Create New Team</span>
          </h4>
          <form onSubmit={handleCreateTeam} className="flex items-center gap-3 mt-3">
            <input
              type="text"
              placeholder="Team name (e.g. Backend Engineering, QA)"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              className="flex-1 h-9 px-3 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary"
            />
            <button
              type="submit"
              disabled={creatingTeam}
              className="h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
            >
              {creatingTeam ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlusCircle className="w-3.5 h-3.5" />}
              <span>{creatingTeam ? 'Creating...' : 'Create Team'}</span>
            </button>
          </form>
        </div>

      </div>

      {/* SECTION 1: TEAMS & TEAM-ASSIGNED KEYS */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Users className="w-4 h-4 text-primary" />
            <span>Teams & Shared Team Keys ({teams.length})</span>
          </h3>
          <button onClick={fetchDirectory} className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {teams.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground italic">
            No teams created yet. Use the form above to create your first team.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {teams.map((t) => (
              <div key={t.team_id} className="p-4 rounded-xl bg-secondary/30 border border-border space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-primary" />
                    <span className="font-bold text-sm text-foreground">{t.team_name}</span>
                  </div>
                  <span className="text-xs text-muted-foreground font-mono">
                    {t.assigned_keys.length} Team Key(s)
                  </span>
                </div>

                {t.assigned_keys.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">No keys assigned to this team yet.</p>
                ) : (
                  <div className="space-y-2">
                    {t.assigned_keys.map(k => (
                      <div key={k.id} className="p-2.5 rounded-lg bg-background border border-border flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <Key className="w-3.5 h-3.5 text-amber-400" />
                          <span className="font-bold text-foreground">{k.key_label}</span>
                          <span className="text-[10px] text-muted-foreground font-mono">({k.proxy_route_label})</span>
                        </div>
                        <code className="text-emerald-400 font-mono font-bold text-xs">{k.virtual_key}</code>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SECTION 2: INDIVIDUAL MEMBERS & USER-ASSIGNED KEYS */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <User className="w-4 h-4 text-primary" />
            <span>Workspace Members & Individual Assignments ({members.length})</span>
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4">
          {members.map((m) => (
            <div key={m.user_id} className="p-4 rounded-xl bg-secondary/30 border border-border space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <User className="w-4 h-4 text-primary" />
                  <span className="font-bold text-sm text-foreground">{m.email}</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-primary/20 text-primary border border-primary/30">
                    {m.role}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground font-mono">
                  {m.assigned_keys.length} Key(s) Assigned
                </span>
              </div>

              {m.assigned_keys.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">No personal developer keys assigned.</p>
              ) : (
                <div className="space-y-2">
                  {m.assigned_keys.map(k => (
                    <div key={k.id} className="p-2.5 rounded-lg bg-background border border-border flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <Key className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="font-bold text-foreground">{k.key_label}</span>
                        <span className="text-[10px] text-muted-foreground font-mono">({k.proxy_route_label})</span>
                      </div>
                      <code className="text-emerald-400 font-mono font-bold text-xs">{k.virtual_key}</code>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

    </div>
  );
}
