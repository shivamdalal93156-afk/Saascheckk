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
  FolderPlus,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Activity,
  CreditCard,
  HelpCircle
} from 'lucide-react';
import { invalidateClientCache } from './utils/cache.js';

export default function TeamMembersTab({ token }) {
  const [members, setMembers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [unassigned, setUnassigned] = useState({ assigned_keys: [], assigned_subscriptions: [] });
  const [expandedTeams, setExpandedTeams] = useState({});
  const [expandedMembers, setExpandedMembers] = useState({});
  const [expandUnassigned, setExpandUnassigned] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Invite Member state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('developer');
  const [inviteTeamId, setInviteTeamId] = useState('');
  const [inviting, setInviting] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  // New Team & Team Member state
  const [teamName, setTeamName] = useState('');
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [selectedTeamMember, setSelectedTeamMember] = useState({});
  const [addingMemberTeamId, setAddingMemberTeamId] = useState(null);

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
      setUnassigned(data.unassigned || { assigned_keys: [], assigned_subscriptions: [] });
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
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole, team_id: inviteTeamId || null })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate invite link.');

      invalidateClientCache();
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

      invalidateClientCache();
      setTeamName('');
      setSuccessMsg('Team created successfully!');
      fetchDirectory();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingTeam(false);
    }
  };

  const handleAddMemberToTeam = async (teamId, teamName) => {
    const userId = selectedTeamMember[teamId];
    if (!userId) {
      setError(`Please select a member from the dropdown to add to ${teamName}.`);
      return;
    }

    try {
      setAddingMemberTeamId(teamId);
      setError('');
      setSuccessMsg('');
      const res = await fetch(`/api/teams/${teamId}/members`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to add member to team.');
      }
      invalidateClientCache();
      setSuccessMsg(data.message || `Member added to ${teamName} successfully!`);
      setSelectedTeamMember(prev => ({ ...prev, [teamId]: '' }));
      fetchDirectory();
    } catch (err) {
      setError(err.message);
    } finally {
      setAddingMemberTeamId(null);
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
            <div className="flex flex-col sm:flex-row items-center gap-2.5">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="w-full sm:w-auto h-9 px-3 rounded-lg bg-background border border-border text-xs font-semibold focus:outline-none focus:border-primary"
              >
                <option value="developer">Developer Role</option>
                <option value="admin">Admin Role</option>
              </select>
              <select
                value={inviteTeamId}
                onChange={(e) => setInviteTeamId(e.target.value)}
                className="w-full sm:flex-1 h-9 px-3 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="">Assign to Team (Optional)</option>
                {teams.map(t => (
                  <option key={t.team_id} value={t.team_id}>{t.team_name}</option>
                ))}
              </select>
              <button
                type="submit"
                disabled={inviting}
                className="w-full sm:w-auto h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-50 shrink-0"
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

      {/* SECTION 1: UNIFIED TEAMS DIRECTORY */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" />
              <span>Teams Spend & Assignments Directory ({teams.length})</span>
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">Unified spend audit of shared team API keys and logged team SaaS subscriptions.</p>
          </div>
          <button onClick={fetchDirectory} className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground" title="Refresh Directory">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {teams.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground italic">
            No teams created yet. Use the panel above to create your first workspace team.
          </div>
        ) : (
          <div className="space-y-3">
            {teams.map((t) => {
              const isOpen = !!expandedTeams[t.team_id];
              const totalKeysCost = t.assigned_keys.reduce((sum, k) => sum + (parseFloat(k.total_cost) || 0), 0);
              const totalSubsCost = t.assigned_subscriptions.reduce((sum, s) => sum + (parseFloat(s.cost_usd) || 0), 0);

              return (
                <div key={t.team_id} className="border border-border rounded-xl overflow-hidden bg-secondary/15 transition-all">
                  {/* Summary Header */}
                  <div
                    onClick={() => setExpandedTeams(prev => ({ ...prev, [t.team_id]: !isOpen }))}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-secondary/45 transition-colors select-none"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                        <Users className="w-4.5 h-4.5" />
                      </div>
                      <div>
                        <h4 className="text-xs font-extrabold text-foreground">{t.team_name}</h4>
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          Created {t.created_at ? new Date(t.created_at).toLocaleDateString() : 'N/A'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-3 text-right">
                        <div className="hidden sm:block">
                          <span className="text-[10px] font-bold text-foreground">
                            {(t.members || []).length} Member{(t.members || []).length !== 1 ? 's' : ''}
                          </span>
                          <span className="text-[9px] text-muted-foreground block font-mono">
                            Assigned
                          </span>
                        </div>
                        <div className="h-6 w-px bg-border hidden sm:block" />
                        <div className="hidden sm:block">
                          <span className="text-[10px] font-bold text-foreground">
                            {t.assigned_keys.length} API Key{t.assigned_keys.length !== 1 ? 's' : ''}
                          </span>
                          <span className="text-[9px] text-muted-foreground block font-mono">
                            Spend: ${totalKeysCost < 0.01 && totalKeysCost > 0 ? totalKeysCost.toFixed(4) : totalKeysCost.toFixed(2)}
                          </span>
                        </div>
                        <div className="h-6 w-px bg-border hidden sm:block" />
                        <div>
                          <span className="text-[10px] font-bold text-foreground">
                            {t.assigned_subscriptions.length} Subscription{t.assigned_subscriptions.length !== 1 ? 's' : ''}
                          </span>
                          <span className="text-[9px] text-muted-foreground block font-mono">
                            Cost: ${totalSubsCost.toFixed(2)}/mo
                          </span>
                        </div>
                      </div>
                      <div className="text-muted-foreground">
                        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Assignments Details */}
                  {isOpen && (
                    <div className="p-4 border-t border-border bg-card/45 grid grid-cols-1 md:grid-cols-2 gap-4 animate-fade-in">
                      
                      {/* Top Action: Add Member to Team */}
                      <div className="md:col-span-2 pb-3 border-b border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <UserPlus className="w-3.5 h-3.5 text-primary" />
                          <span className="text-xs font-bold text-foreground">Add Member to {t.team_name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={selectedTeamMember[t.team_id] || ''}
                            onChange={(e) => setSelectedTeamMember(prev => ({ ...prev, [t.team_id]: e.target.value }))}
                            className="h-8 px-2.5 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary"
                          >
                            <option value="">Select workspace member...</option>
                            {members.map(m => (
                              <option key={m.user_id} value={m.user_id}>
                                {m.email} ({m.role})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={addingMemberTeamId === t.team_id}
                            onClick={() => handleAddMemberToTeam(t.team_id, t.team_name)}
                            className="h-8 px-3 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center gap-1 shrink-0 shadow-sm disabled:opacity-50"
                          >
                            {addingMemberTeamId === t.team_id ? <Loader2 className="w-3 h-3 animate-spin" /> : <PlusCircle className="w-3 h-3" />}
                            <span>Add</span>
                          </button>
                        </div>
                      </div>

                      {/* Team Members List */}
                      <div className="md:col-span-2 space-y-2 pb-3 border-b border-border/50">
                        <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-primary" />
                          <span>Assigned Team Members ({(t.members || []).length})</span>
                        </h5>
                        {(t.members || []).length === 0 ? (
                          <p className="text-[11px] text-muted-foreground italic py-1">No members added to this team yet. Use the dropdown above to add workspace members.</p>
                        ) : (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {t.members.map(m => (
                              <div key={m.user_id} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-background border border-border text-xs shadow-xs">
                                <span className="font-bold text-foreground">{m.name || m.email}</span>
                                <span className="text-[10px] text-muted-foreground font-mono">({m.email})</span>
                                <span className="text-[9px] bg-primary/10 text-primary px-1.5 py-0.5 rounded font-bold uppercase">{m.role}</span>
                                <button
                                  type="button"
                                  title="Remove from team"
                                  onClick={async () => {
                                    try {
                                      const res = await fetch(`/api/teams/${t.team_id}/members/${m.user_id}`, {
                                        method: 'DELETE',
                                        headers: { 'Authorization': `Bearer ${token}` }
                                      });
                                      if (!res.ok) throw new Error('Failed to remove member.');
                                      invalidateClientCache();
                                      setSuccessMsg(`Removed ${m.name || m.email} from ${t.team_name}`);
                                      fetchDirectory();
                                    } catch (err) {
                                      setError(err.message);
                                    }
                                  }}
                                  className="text-muted-foreground hover:text-destructive text-xs ml-1 font-bold transition-colors"
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Left half: AI Keys */}
                      <div className="space-y-3">
                        <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <Key className="w-3.5 h-3.5 text-amber-500" />
                          <span>AI Developer Keys ({t.assigned_keys.length})</span>
                        </h5>

                        {t.assigned_keys.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground italic py-2">No developer keys assigned to this team.</p>
                        ) : (
                          <div className="space-y-2">
                            {t.assigned_keys.map(k => (
                              <div key={k.id} className="p-3 rounded-lg bg-background border border-border flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-foreground">{k.key_label}</span>
                                  <span className="text-[9px] bg-secondary px-1.5 py-0.5 rounded text-muted-foreground font-mono">
                                    {k.proxy_route_label}
                                  </span>
                                </div>
                                <code className="text-emerald-400 font-mono text-[11px] select-all bg-secondary/40 px-2 py-0.5 rounded block truncate">
                                  {k.virtual_key}
                                </code>
                                <div className="flex items-center gap-3 text-[10px] text-muted-foreground pt-1 border-t border-border/40 font-mono">
                                  <span className="flex items-center gap-1">
                                    <Activity className="w-3 h-3 text-primary" /> {k.request_count} reqs
                                  </span>
                                  <span className="flex items-center gap-1">
                                    <DollarSign className="w-3 h-3 text-amber-500" /> ${parseFloat(k.total_cost || 0).toFixed(4)}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Right half: SaaS Subscriptions */}
                      <div className="space-y-3">
                        <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5 text-primary" />
                          <span>SaaS Subscriptions ({t.assigned_subscriptions.length})</span>
                        </h5>

                        {t.assigned_subscriptions.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground italic py-2">No SaaS subscriptions logged for this team.</p>
                        ) : (
                          <div className="space-y-2">
                            {t.assigned_subscriptions.map(s => (
                              <div key={s.id} className="p-3 rounded-lg bg-background border border-border flex flex-col gap-1.5 text-left">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-foreground capitalize">{s.provider}</span>
                                  <span className="text-xs font-extrabold text-primary font-mono">
                                    ${parseFloat(s.cost_usd || 0).toFixed(2)}/mo
                                  </span>
                                </div>
                                {s.description && (
                                  <p className="text-[11px] text-muted-foreground italic leading-relaxed">{s.description}</p>
                                )}
                                <div className="text-[9px] text-muted-foreground font-mono">
                                  Logged: {new Date(s.date_bucket).toLocaleDateString()}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SECTION 2: UNIFIED MEMBERS DIRECTORY */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <User className="w-4 h-4 text-primary" />
              <span>Workspace Members Spend & Assignments ({members.length})</span>
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">Audit of individual developer keys usage and assigned SaaS subscriptions.</p>
          </div>
        </div>

        <div className="space-y-3">
          {members.map((m) => {
            const isOpen = !!expandedMembers[m.user_id];
            const totalKeysCost = m.assigned_keys.reduce((sum, k) => sum + (parseFloat(k.total_cost) || 0), 0);
            const totalSubsCost = m.assigned_subscriptions.reduce((sum, s) => sum + (parseFloat(s.cost_usd) || 0), 0);

            return (
              <div key={m.user_id} className="border border-border rounded-xl overflow-hidden bg-secondary/15 transition-all">
                {/* Summary Header */}
                <div
                  onClick={() => setExpandedMembers(prev => ({ ...prev, [m.user_id]: !isOpen }))}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-secondary/45 transition-colors select-none"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center font-bold text-xs text-primary">
                      {m.email.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-extrabold text-foreground">{m.email}</h4>
                        <span className="px-1.5 py-0.2 rounded text-[8px] font-extrabold uppercase bg-primary/10 text-primary border border-primary/20">
                          {m.role}
                        </span>
                      </div>
                      <p className="text-[10px] text-muted-foreground mt-0.5">User ID: {m.user_id.slice(0, 8)}...</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-3 text-right">
                      <div className="hidden sm:block">
                        <span className="text-[10px] font-bold text-foreground">
                          {m.assigned_keys.length} API Key{m.assigned_keys.length !== 1 ? 's' : ''}
                        </span>
                        <span className="text-[9px] text-muted-foreground block font-mono">
                          Spend: ${totalKeysCost < 0.01 && totalKeysCost > 0 ? totalKeysCost.toFixed(4) : totalKeysCost.toFixed(2)}
                        </span>
                      </div>
                      <div className="h-6 w-px bg-border hidden sm:block" />
                      <div>
                        <span className="text-[10px] font-bold text-foreground">
                          {m.assigned_subscriptions.length} Subscription{m.assigned_subscriptions.length !== 1 ? 's' : ''}
                        </span>
                        <span className="text-[9px] text-muted-foreground block font-mono">
                          Cost: ${totalSubsCost.toFixed(2)}/mo
                        </span>
                      </div>
                    </div>
                    <div className="text-muted-foreground">
                      {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </div>
                  </div>
                </div>

                {/* Expanded Assignments Details */}
                {isOpen && (
                  <div className="p-4 border-t border-border bg-card/45 grid grid-cols-1 md:grid-cols-2 gap-4 animate-fade-in">
                    {/* Left half: AI Keys */}
                    <div className="space-y-3">
                      <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Key className="w-3.5 h-3.5 text-amber-500" />
                        <span>AI Developer Keys ({m.assigned_keys.length})</span>
                      </h5>

                      {m.assigned_keys.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground italic py-2">No developer keys assigned to this member.</p>
                      ) : (
                        <div className="space-y-2">
                          {m.assigned_keys.map(k => (
                            <div key={k.id} className="p-3 rounded-lg bg-background border border-border flex flex-col gap-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-foreground">{k.key_label}</span>
                                <span className="text-[9px] bg-secondary px-1.5 py-0.5 rounded text-muted-foreground font-mono">
                                  {k.proxy_route_label}
                                </span>
                              </div>
                              <code className="text-emerald-400 font-mono text-[11px] select-all bg-secondary/40 px-2 py-0.5 rounded block truncate">
                                {k.virtual_key}
                              </code>
                              <div className="flex items-center gap-3 text-[10px] text-muted-foreground pt-1 border-t border-border/40 font-mono">
                                <span className="flex items-center gap-1">
                                  <Activity className="w-3 h-3 text-primary" /> {k.request_count} reqs
                                </span>
                                <span className="flex items-center gap-1">
                                  <DollarSign className="w-3 h-3 text-amber-500" /> ${parseFloat(k.total_cost || 0).toFixed(4)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Right half: SaaS Subscriptions */}
                    <div className="space-y-3">
                      <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-primary" />
                        <span>SaaS Subscriptions ({m.assigned_subscriptions.length})</span>
                      </h5>

                      {m.assigned_subscriptions.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground italic py-2">No SaaS subscriptions logged for this member.</p>
                      ) : (
                        <div className="space-y-2">
                          {m.assigned_subscriptions.map(s => (
                            <div key={s.id} className="p-3 rounded-lg bg-background border border-border flex flex-col gap-1.5 text-left">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-foreground capitalize">{s.provider}</span>
                                <span className="text-xs font-extrabold text-primary font-mono">
                                  ${parseFloat(s.cost_usd || 0).toFixed(2)}/mo
                                </span>
                              </div>
                              {s.description && (
                                <p className="text-[11px] text-muted-foreground italic leading-relaxed">{s.description}</p>
                              )}
                              <div className="text-[9px] text-muted-foreground font-mono">
                                Logged: {new Date(s.date_bucket).toLocaleDateString()}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 3: UNASSIGNED RESOURCES DIRECTORY */}
      <div className="bg-card border border-border rounded-xl p-6 shadow-md space-y-4">
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Shield className="w-4 h-4 text-primary" />
              <span>Unassigned Workspace Assets ({unassigned.assigned_keys.length + unassigned.assigned_subscriptions.length})</span>
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">Audit developer keys and SaaS subscriptions that have not been assigned to any team or individual.</p>
          </div>
        </div>

        <div className="border border-border rounded-xl overflow-hidden bg-secondary/15 transition-all">
          <div
            onClick={() => setExpandUnassigned(prev => !prev)}
            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-secondary/45 transition-colors select-none"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-yellow-500/10 border border-yellow-500/20 flex items-center justify-center text-yellow-500">
                <Shield className="w-4.5 h-4.5" />
              </div>
              <div>
                <h4 className="text-xs font-extrabold text-foreground">Unassigned / Global Resources</h4>
                <p className="text-[10px] text-muted-foreground mt-0.5">System-wide assets without user or team ownership</p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="flex items-center gap-3 text-right">
                <div className="hidden sm:block">
                  <span className="text-[10px] font-bold text-foreground">
                    {unassigned.assigned_keys.length} API Key{unassigned.assigned_keys.length !== 1 ? 's' : ''}
                  </span>
                  <span className="text-[9px] text-muted-foreground block font-mono">
                    Spend: ${unassigned.assigned_keys.reduce((sum, k) => sum + (parseFloat(k.total_cost) || 0), 0).toFixed(2)}
                  </span>
                </div>
                <div className="h-6 w-px bg-border hidden sm:block" />
                <div>
                  <span className="text-[10px] font-bold text-foreground">
                    {unassigned.assigned_subscriptions.length} Subscription{unassigned.assigned_subscriptions.length !== 1 ? 's' : ''}
                  </span>
                  <span className="text-[9px] text-muted-foreground block font-mono">
                    Cost: ${unassigned.assigned_subscriptions.reduce((sum, s) => sum + (parseFloat(s.cost_usd) || 0), 0).toFixed(2)}/mo
                  </span>
                </div>
              </div>
              <div className="text-muted-foreground">
                {expandUnassigned ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </div>
          </div>

          {expandUnassigned && (
            <div className="p-4 border-t border-border bg-card/45 grid grid-cols-1 md:grid-cols-2 gap-4 animate-fade-in">
              {/* Left half: AI Keys */}
              <div className="space-y-3">
                <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-amber-500" />
                  <span>AI Developer Keys ({unassigned.assigned_keys.length})</span>
                </h5>

                {unassigned.assigned_keys.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground italic py-2">No unassigned developer keys.</p>
                ) : (
                  <div className="space-y-2">
                    {unassigned.assigned_keys.map(k => (
                      <div key={k.id} className="p-3 rounded-lg bg-background border border-border flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-foreground">{k.key_label}</span>
                          <span className="text-[9px] bg-secondary px-1.5 py-0.5 rounded text-muted-foreground font-mono">
                            {k.proxy_route_label}
                          </span>
                        </div>
                        <code className="text-emerald-400 font-mono text-[11px] select-all bg-secondary/40 px-2 py-0.5 rounded block truncate">
                          {k.virtual_key}
                        </code>
                        <div className="flex items-center gap-3 text-[10px] text-muted-foreground pt-1 border-t border-border/40 font-mono">
                          <span className="flex items-center gap-1">
                            <Activity className="w-3 h-3 text-primary" /> {k.request_count} reqs
                          </span>
                          <span className="flex items-center gap-1">
                            <DollarSign className="w-3 h-3 text-amber-500" /> ${parseFloat(k.total_cost || 0).toFixed(4)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Right half: SaaS Subscriptions */}
              <div className="space-y-3">
                <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-primary" />
                  <span>SaaS Subscriptions ({unassigned.assigned_subscriptions.length})</span>
                </h5>

                {unassigned.assigned_subscriptions.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground italic py-2">No unassigned SaaS subscriptions logged.</p>
                ) : (
                  <div className="space-y-2">
                    {unassigned.assigned_subscriptions.map(s => (
                      <div key={s.id} className="p-3 rounded-lg bg-background border border-border flex flex-col gap-1.5 text-left">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-foreground capitalize">{s.provider}</span>
                          <span className="text-xs font-extrabold text-primary font-mono">
                            ${parseFloat(s.cost_usd || 0).toFixed(2)}/mo
                          </span>
                        </div>
                        {s.description && (
                          <p className="text-[11px] text-muted-foreground italic leading-relaxed">{s.description}</p>
                        )}
                        <div className="text-[9px] text-muted-foreground font-mono">
                          Logged: {new Date(s.date_bucket).toLocaleDateString()}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
