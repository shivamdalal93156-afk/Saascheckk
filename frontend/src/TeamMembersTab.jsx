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
  Copy,
  Check,
  UserPlus,
  FolderPlus,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Activity,
  CreditCard,
  Building2,
  Search,
  ExternalLink,
  Terminal
} from 'lucide-react';
import { cachedFetch, getCachedData, invalidateClientCache } from './utils/cache.js';
import SetupInstructionsCard from './SetupInstructionsCard';

export default function TeamMembersTab({ token }) {
  const cachedDir = getCachedData('/api/members/assignments');
  const [members, setMembers] = useState(() => cachedDir?.members || []);
  const [teams, setTeams] = useState(() => cachedDir?.teams || []);
  const [unassigned, setUnassigned] = useState(() => cachedDir?.unassigned || { assigned_keys: [], assigned_subscriptions: [] });
  const [subTab, setSubTab] = useState('members'); // 'members' | 'teams' | 'unassigned'
  const [expandedRow, setExpandedRow] = useState(null);
  const [expandedTeam, setExpandedTeam] = useState(null);
  const [loading, setLoading] = useState(() => !cachedDir);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [expandedKeyInstructionsId, setExpandedKeyInstructionsId] = useState(null);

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

  const fetchDirectory = async (forceFresh = false) => {
    try {
      setError('');
      const data = await cachedFetch(
        '/api/members/assignments',
        token,
        forceFresh ? 0 : 300000, // 5 minutes TTL
        (freshData) => {
          setMembers(freshData.members || []);
          setTeams(freshData.teams || []);
          setUnassigned(freshData.unassigned || { assigned_keys: [], assigned_subscriptions: [] });
        }
      );
      setMembers(data?.members || []);
      setTeams(data?.teams || []);
      setUnassigned(data?.unassigned || { assigned_keys: [], assigned_subscriptions: [] });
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

      invalidateClientCache('/api/members/assignments');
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

      invalidateClientCache('/api/members/assignments');
      invalidateClientCache('/api/members/assignee-options');
      invalidateClientCache('/api/teams/spend-summary');
      invalidateClientCache('/api/dashboard/rollup');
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
      invalidateClientCache('/api/members/assignments');
      invalidateClientCache('/api/members/assignee-options');
      invalidateClientCache('/api/teams/spend-summary');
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

  const handleRevokeKey = async (keyId, keyLabel) => {
    if (!window.confirm(`Are you sure you want to revoke key "${keyLabel}"? Any application using this key will immediately be blocked.`)) {
      return;
    }
    try {
      setError('');
      setSuccessMsg('');
      const res = await fetch(`/api/developer-keys/${keyId}/revoke`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to revoke key.');
      invalidateClientCache('/api/members/assignments');
      invalidateClientCache('/api/services/summary');
      setSuccessMsg(`Developer key "${keyLabel}" has been revoked.`);
      fetchDirectory();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleReactivateKey = async (keyId, keyLabel) => {
    if (!window.confirm(`Reactivate developer key "${keyLabel}"?`)) {
      return;
    }
    try {
      setError('');
      setSuccessMsg('');
      const res = await fetch(`/api/developer-keys/${keyId}/reactivate`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reactivate key.');
      invalidateClientCache('/api/members/assignments');
      invalidateClientCache('/api/services/summary');
      setSuccessMsg(`Developer key "${keyLabel}" has been reactivated.`);
      fetchDirectory();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteKey = async (keyId, keyLabel) => {
    if (!window.confirm(`Delete key "${keyLabel}"? This will hide the key from active views while preserving all historical logs and spend attribution.`)) {
      return;
    }
    try {
      setError('');
      setSuccessMsg('');
      const res = await fetch(`/api/developer-keys/${keyId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete key.');
      invalidateClientCache('/api/members/assignments');
      invalidateClientCache('/api/services/summary');
      setSuccessMsg(`Developer key "${keyLabel}" has been deleted.`);
      fetchDirectory();
    } catch (err) {
      setError(err.message);
    }
  };

  // Filter members by search query
  const filteredMembers = members.filter(m => 
    !searchFilter || 
    m.email.toLowerCase().includes(searchFilter.toLowerCase()) || 
    (m.name && m.name.toLowerCase().includes(searchFilter.toLowerCase())) ||
    m.role.toLowerCase().includes(searchFilter.toLowerCase())
  );



  return (
    <div className="space-y-6 max-w-6xl mx-auto">

      {/* Notifications */}
      {error && (
        <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-lg bg-emerald-500/10 dark:bg-sky-500/10 border border-emerald-500/20 dark:border-sky-500/20 text-emerald-600 dark:text-sky-400 text-xs flex items-center gap-2 font-bold">
          <CheckCircle2 className="w-4 h-4" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Invite Token Link Banner */}
      {generatedInviteUrl && (
        <div className="p-4 rounded-xl bg-card border-2 border-primary/40 shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground flex items-center gap-2">
              <Mail className="w-4 h-4 text-primary" />
              <span>Invite Token Link Generated</span>
            </span>
            <button
              onClick={() => setGeneratedInviteUrl('')}
              className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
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
              className="h-9 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'Copied Link' : 'Copy Link'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TOP CONTROLS: Invite & Team Creation Bar */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Invite Member */}
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-primary" />
              <span>Invite Member</span>
            </h4>
          </div>
          <form onSubmit={handleSendInvite} className="flex flex-col sm:flex-row items-center gap-2">
            <input
              type="email"
              placeholder="Email address"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="w-full sm:flex-1 h-9 px-3 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value)}
              className="w-full sm:w-auto h-9 px-2.5 rounded-lg bg-background border border-border text-xs font-semibold focus:outline-none focus:border-primary"
            >
              <option value="developer">Developer</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="submit"
              disabled={inviting}
              className="w-full sm:w-auto h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-all disabled:opacity-50 shrink-0 cursor-pointer"
            >
              {inviting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlusCircle className="w-3.5 h-3.5" />}
              <span>Invite</span>
            </button>
          </form>
        </div>

        {/* Create Team */}
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
          <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-primary" />
            <span>Create Team</span>
          </h4>
          <form onSubmit={handleCreateTeam} className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Team name (e.g. Frontend, QA, Core)"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              className="flex-1 h-9 px-3 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary"
            />
            <button
              type="submit"
              disabled={creatingTeam}
              className="h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all disabled:opacity-50 shrink-0 cursor-pointer"
            >
              {creatingTeam ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlusCircle className="w-3.5 h-3.5" />}
              <span>Create</span>
            </button>
          </form>
        </div>
      </div>

      {/* VIEW SELECTOR & SEARCH HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border rounded-xl p-3 shadow-sm">
        {/* Navigation Tabs */}
        <div className="inline-flex p-1 bg-secondary/80 border border-border rounded-lg gap-1">
          <button
            onClick={() => setSubTab('members')}
            className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
              subTab === 'members'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Member Spend Directory {loading && members.length === 0 ? '' : `(${members.length})`}</span>
          </button>
          <button
            onClick={() => setSubTab('teams')}
            className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
              subTab === 'teams'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Teams Structure {loading && teams.length === 0 ? '' : `(${teams.length})`}</span>
          </button>
          <button
            onClick={() => setSubTab('unassigned')}
            className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${
              subTab === 'unassigned'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Unassigned Assets {loading && !cachedDir ? '' : `(${unassigned.assigned_keys.length + unassigned.assigned_subscriptions.length})`}</span>
          </button>
        </div>

        {/* Search & Refresh */}
        <div className="flex items-center gap-2">
          {subTab === 'members' && (
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
              <input
                type="text"
                placeholder="Filter members..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="w-full h-8 pl-8 pr-3 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary"
              />
            </div>
          )}
          <button
            onClick={() => {
              invalidateClientCache('/api/members/assignments');
              fetchDirectory(true);
            }}
            className="p-2 rounded-lg bg-secondary hover:bg-secondary/80 border border-border text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title="Refresh Directory"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* VIEW 1: INDIVIDUAL MEMBERS SPEND DIRECTORY (COMPACT DATA TABLE) */}
      {subTab === 'members' && (
        <div className="bg-card border border-border rounded-xl shadow-md overflow-hidden">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <User className="w-4 h-4 text-primary" />
                <span>Individual Member Spend Accountability</span>
              </h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">Scannable directory of member roles, assigned developer API keys, SaaS subscriptions, and total cost.</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-secondary/40 text-muted-foreground uppercase text-[10px] font-extrabold tracking-wider">
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Assigned Team</th>
                  <th className="py-3 px-4 text-right">API Keys & Spend</th>
                  <th className="py-3 px-4 text-right">SaaS Subs Cost</th>
                  <th className="py-3 px-4 text-right">Total Direct Cost</th>
                  <th className="py-3 px-4 text-center">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {loading && members.length === 0 ? (
                  [1, 2, 3, 4, 5].map((k) => (
                    <tr key={k} className="animate-pulse">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-secondary/80 shrink-0" />
                          <div className="space-y-1.5">
                            <div className="h-3.5 w-32 bg-secondary/80 rounded" />
                            <div className="h-2.5 w-20 bg-secondary/60 rounded" />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-5 w-16 bg-secondary/80 rounded" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-5 w-20 bg-secondary/80 rounded" />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="space-y-1 inline-block text-right">
                          <div className="h-3.5 w-14 bg-secondary/80 rounded ml-auto" />
                          <div className="h-2.5 w-10 bg-secondary/60 rounded ml-auto" />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="space-y-1 inline-block text-right">
                          <div className="h-3.5 w-14 bg-secondary/80 rounded ml-auto" />
                          <div className="h-2.5 w-10 bg-secondary/60 rounded ml-auto" />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="h-4 w-16 bg-secondary/80 rounded ml-auto" />
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="w-4 h-4 bg-secondary/60 rounded mx-auto" />
                      </td>
                    </tr>
                  ))
                ) : filteredMembers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-xs text-muted-foreground italic">
                      {searchFilter ? 'No members found matching your search.' : 'No members registered yet.'}
                    </td>
                  </tr>
                ) : (
                  filteredMembers.map((m) => {
                    const keysCost = m.assigned_keys.reduce((sum, k) => sum + (parseFloat(k.total_cost) || 0), 0);
                    const subsCost = m.assigned_subscriptions.reduce((sum, s) => sum + (parseFloat(s.cost_usd) || 0), 0);
                    const totalMemberCost = keysCost + subsCost;
                    const isExpanded = expandedRow === m.user_id;

                    // Find team membership
                    const memberTeam = teams.find(t => (t.members || []).some(tm => tm.user_id === m.user_id));

                    return (
                      <React.Fragment key={m.user_id}>
                        <tr 
                          onClick={() => setExpandedRow(isExpanded ? null : m.user_id)}
                          className="hover:bg-secondary/30 transition-colors cursor-pointer"
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <div className="w-7 h-7 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center font-bold text-xs text-primary shrink-0">
                                {m.email.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <span className="font-bold text-foreground block">{m.email}</span>
                                {m.name && <span className="text-[10px] text-muted-foreground">{m.name}</span>}
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              m.role === 'admin' 
                                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20' 
                                : 'bg-primary/10 text-primary border border-primary/20'
                            }`}>
                              {m.role}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            {memberTeam ? (
                              <span className="px-2 py-0.5 rounded bg-secondary text-foreground text-[11px] font-semibold border border-border">
                                {memberTeam.team_name}
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground italic">No team</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono">
                            <div className="font-bold text-foreground">${keysCost < 0.01 && keysCost > 0 ? keysCost.toFixed(4) : keysCost.toFixed(2)}</div>
                            <div className="text-[10px] text-muted-foreground">{m.assigned_keys.length} key{m.assigned_keys.length !== 1 ? 's' : ''}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono">
                            <div className="font-bold text-foreground">${subsCost.toFixed(2)}</div>
                            <div className="text-[10px] text-muted-foreground">{m.assigned_subscriptions.length} sub{m.assigned_subscriptions.length !== 1 ? 's' : ''}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono">
                            <div className="font-extrabold text-primary text-xs">
                              ${totalMemberCost < 0.01 && totalMemberCost > 0 ? totalMemberCost.toFixed(4) : totalMemberCost.toFixed(2)}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-center text-muted-foreground">
                            {isExpanded ? <ChevronUp className="w-4 h-4 mx-auto" /> : <ChevronDown className="w-4 h-4 mx-auto" />}
                          </td>
                        </tr>

                        {/* Inline Detail Drawer */}
                        {isExpanded && (
                          <tr className="bg-secondary/20">
                            <td colSpan={7} className="p-4 border-t border-b border-border">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-fade-in">
                                
                                {/* API Keys assigned */}
                                <div className="space-y-2">
                                  <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                    <Key className="w-3.5 h-3.5 text-amber-500" />
                                    <span>Assigned Virtual Keys ({m.assigned_keys.length})</span>
                                  </h5>
                                  {m.assigned_keys.length === 0 ? (
                                    <p className="text-[11px] text-muted-foreground italic">No virtual API keys assigned to this member.</p>
                                  ) : (
                                    <div className="space-y-1.5">
                                      {m.assigned_keys.map(k => (
                                        <div key={k.id} className="p-2.5 rounded-lg bg-background border border-border text-xs flex flex-col gap-1">
                                          <div className="flex items-center justify-between font-semibold">
                                            <div className="flex items-center gap-1.5">
                                              <span>{k.key_label}</span>
                                              <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${
                                                k.status === 'revoked'
                                                  ? 'bg-rose-500/10 text-rose-500 border border-rose-500/20'
                                                  : 'bg-emerald-500/10 dark:bg-sky-500/10 text-emerald-600 dark:text-sky-400 border border-emerald-500/20 dark:border-sky-500/20'
                                              }`}>
                                                {k.status === 'revoked' ? 'REVOKED' : 'ACTIVE'}
                                              </span>
                                            </div>
                                            <span className="text-[10px] font-mono text-muted-foreground">{k.proxy_route_label}</span>
                                          </div>
                                          <code className={`font-mono text-[10px] bg-secondary/50 px-2 py-0.5 rounded truncate select-all ${
                                            k.status === 'revoked' ? 'line-through opacity-60 text-muted-foreground' : 'text-emerald-600 dark:text-sky-400'
                                          }`}>
                                            {k.virtual_key}
                                          </code>
                                           <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono pt-1">
                                             <span>{k.request_count} reqs • ${parseFloat(k.total_cost || 0).toFixed(4)}</span>
                                             <div className="flex items-center gap-2">
                                               <button
                                                 type="button"
                                                 onClick={() => setExpandedKeyInstructionsId(expandedKeyInstructionsId === k.id ? null : k.id)}
                                                 className="px-2 py-0.5 rounded bg-secondary hover:bg-secondary/80 text-foreground border border-border text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                                               >
                                                 <Terminal className="w-3 h-3 text-emerald-400" />
                                                 <span>{expandedKeyInstructionsId === k.id ? 'Hide Instructions' : 'Setup Instructions'}</span>
                                               </button>
                                               {k.status === 'revoked' ? (
                                                 <div className="flex items-center gap-1.5">
                                                   <button
                                                     onClick={() => handleReactivateKey(k.id, k.key_label)}
                                                     className="px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20 text-[10px] font-bold transition-colors cursor-pointer"
                                                   >
                                                     Reactivate
                                                   </button>
                                                   <button
                                                     onClick={() => handleDeleteKey(k.id, k.key_label)}
                                                     className="px-2 py-0.5 rounded bg-destructive/10 text-destructive border border-destructive/20 hover:bg-destructive/20 text-[10px] font-bold transition-colors cursor-pointer"
                                                     title="Delete (hide from active lists)"
                                                   >
                                                     Delete
                                                   </button>
                                                 </div>
                                               ) : (
                                                 <button
                                                   onClick={() => handleRevokeKey(k.id, k.key_label)}
                                                   className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-500 border border-rose-500/20 hover:bg-rose-500/20 text-[10px] font-bold transition-colors cursor-pointer"
                                                 >
                                                   Revoke
                                                 </button>
                                               )}
                                             </div>
                                           </div>

                                           {/* Setup Instructions Dropdown */}
                                           {expandedKeyInstructionsId === k.id && (
                                             <div className="pt-2">
                                               <SetupInstructionsCard
                                                 virtualKey={k.virtual_key}
                                                 provider={k.proxy_route_label || 'openai'}
                                                 proxyBaseUrl={k.proxy_base_url}
                                                 title={`Setup Instructions (${k.key_label})`}
                                                 subtitle={`Configure local environment or IDE for ${k.key_label}`}
                                               />
                                             </div>
                                           )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                {/* SaaS Subscriptions assigned */}
                                <div className="space-y-2">
                                  <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                    <CreditCard className="w-3.5 h-3.5 text-primary" />
                                    <span>Assigned SaaS Subscriptions ({m.assigned_subscriptions.length})</span>
                                  </h5>
                                  {m.assigned_subscriptions.length === 0 ? (
                                    <p className="text-[11px] text-muted-foreground italic">No SaaS subscriptions logged for this member.</p>
                                  ) : (
                                    <div className="space-y-1.5">
                                      {m.assigned_subscriptions.map(s => (
                                        <div key={s.id} className="p-2.5 rounded-lg bg-background border border-border text-xs flex items-center justify-between">
                                          <div>
                                            <span className="font-bold text-foreground capitalize block">{s.provider}</span>
                                            {s.description && <span className="text-[10px] text-muted-foreground italic">{s.description}</span>}
                                          </div>
                                          <span className="font-mono font-bold text-primary text-xs">
                                            ${parseFloat(s.cost_usd || 0).toFixed(2)}/mo
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>

                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 2: TEAMS STRUCTURE DIRECTORY */}
      {subTab === 'teams' && (
        <div className="bg-card border border-border rounded-xl p-5 shadow-md space-y-4">
          <div className="flex items-center justify-between border-b border-border/60 pb-3">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Building2 className="w-4 h-4 text-primary" />
                <span>Teams Structure & Aggregated Roster</span>
              </h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">Manage workspace teams, member assignments, and team-level budget usage.</p>
            </div>
          </div>

          {loading && teams.length === 0 ? (
            <div className="space-y-4">
              {[1, 2, 3].map((k) => (
                <div key={k} className="border border-border rounded-xl bg-secondary/15 overflow-hidden animate-pulse">
                  <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-secondary/30">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-secondary/80 shrink-0" />
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-28 bg-secondary/80 rounded" />
                        <div className="h-2.5 w-20 bg-secondary/60 rounded" />
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="space-y-1 text-right">
                        <div className="h-3.5 w-20 bg-secondary/80 rounded ml-auto" />
                        <div className="h-2.5 w-32 bg-secondary/60 rounded ml-auto" />
                      </div>
                      <div className="h-8 w-28 rounded-lg bg-secondary/80" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : teams.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground italic">
              No teams created yet. Use the Create Team bar above.
            </div>
          ) : (
            <div className="space-y-4">
              {teams.map((t) => {
                const totalKeysCost = t.assigned_keys.reduce((sum, k) => sum + (parseFloat(k.total_cost) || 0), 0);
                const totalSubsCost = t.assigned_subscriptions.reduce((sum, s) => sum + (parseFloat(s.cost_usd) || 0), 0);
                const totalTeamCost = totalKeysCost + totalSubsCost;
                const isExpanded = expandedTeam === t.team_id;

                return (
                  <div key={t.team_id} className="border border-border rounded-xl bg-secondary/15 overflow-hidden">
                    <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-secondary/30">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
                          <Building2 className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-extrabold text-foreground">{t.team_name}</h4>
                          <span className="text-[10px] text-muted-foreground">
                            {(t.members || []).length} Member{(t.members || []).length !== 1 ? 's' : ''} assigned
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right font-mono">
                          <div className="text-xs font-extrabold text-primary">${totalTeamCost.toFixed(2)} total</div>
                          <div className="text-[10px] text-muted-foreground">
                            Keys: ${totalKeysCost.toFixed(2)} • SaaS: ${totalSubsCost.toFixed(2)}
                          </div>
                        </div>
                        <button
                          onClick={() => setExpandedTeam(isExpanded ? null : t.team_id)}
                          className="px-3 py-1.5 rounded-lg bg-background border border-border text-xs font-bold text-foreground flex items-center gap-1 cursor-pointer"
                        >
                          <span>Manage Roster</span>
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    {/* Team Roster & Add Member Section */}
                    {isExpanded && (
                      <div className="p-4 border-t border-border bg-card/60 space-y-4 animate-fade-in">
                        
                        {/* Add Member Dropdown */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-secondary/40 border border-border/70">
                          <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                            <UserPlus className="w-3.5 h-3.5 text-primary" />
                            <span>Add Member to {t.team_name}</span>
                          </span>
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
                              className="h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1 shrink-0 shadow-xs cursor-pointer disabled:opacity-50"
                            >
                              {addingMemberTeamId === t.team_id ? <Loader2 className="w-3 h-3 animate-spin" /> : <PlusCircle className="w-3 h-3" />}
                              <span>Add</span>
                            </button>
                          </div>
                        </div>

                        {/* Members Pills */}
                        <div className="space-y-2">
                          <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Team Roster ({(t.members || []).length})</h5>
                          {(t.members || []).length === 0 ? (
                            <p className="text-[11px] text-muted-foreground italic">No members assigned to this team yet.</p>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {t.members.map(m => (
                                <div key={m.user_id} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-background border border-border text-xs shadow-2xs">
                                  <span className="font-bold text-foreground">{m.name || m.email}</span>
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
                                        invalidateClientCache('/api/members/assignments');
                                        invalidateClientCache('/api/members/assignee-options');
                                        invalidateClientCache('/api/teams/spend-summary');
                                        setSuccessMsg(`Removed ${m.name || m.email} from ${t.team_name}`);
                                        fetchDirectory();
                                      } catch (err) {
                                        setError(err.message);
                                      }
                                    }}
                                    className="text-muted-foreground hover:text-destructive text-xs ml-1 font-bold cursor-pointer"
                                  >
                                    ×
                                  </button>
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
      )}

      {/* VIEW 3: UNASSIGNED ASSETS DIRECTORY */}
      {subTab === 'unassigned' && (
        <div className="bg-card border border-border rounded-xl p-5 shadow-md space-y-4">
          <div className="border-b border-border pb-3">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Shield className="w-4 h-4 text-primary" />
              <span>Unassigned Workspace Assets ({unassigned.assigned_keys.length + unassigned.assigned_subscriptions.length})</span>
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">Developer keys and SaaS subscriptions that have not been assigned to a team or member.</p>
          </div>

          {loading && !cachedDir ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Keys Skeleton */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-amber-500" />
                  <span>Unassigned API Keys</span>
                </h4>
                <div className="space-y-2">
                  {[1, 2].map((k) => (
                    <div key={k} className="p-3 rounded-lg bg-background border border-border flex flex-col gap-2 animate-pulse">
                      <div className="flex items-center justify-between">
                        <div className="h-3.5 w-24 bg-secondary/80 rounded" />
                        <div className="h-3 w-16 bg-secondary/60 rounded" />
                      </div>
                      <div className="h-5 w-full bg-secondary/60 rounded" />
                      <div className="flex items-center justify-between pt-1">
                        <div className="h-3 w-28 bg-secondary/60 rounded" />
                        <div className="h-6 w-24 bg-secondary/80 rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Subscriptions Skeleton */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-primary" />
                  <span>Unassigned Subscriptions</span>
                </h4>
                <div className="space-y-2">
                  {[1, 2].map((k) => (
                    <div key={k} className="p-3 rounded-lg bg-background border border-border flex items-center justify-between animate-pulse">
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-24 bg-secondary/80 rounded" />
                        <div className="h-2.5 w-32 bg-secondary/60 rounded" />
                      </div>
                      <div className="h-4 w-16 bg-secondary/80 rounded" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Keys */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-amber-500" />
                  <span>Unassigned API Keys ({unassigned.assigned_keys.length})</span>
                </h4>
              {unassigned.assigned_keys.length === 0 ? (
                <p className="text-[11px] text-muted-foreground italic py-3">No unassigned API keys.</p>
              ) : (
                <div className="space-y-2">
                  {unassigned.assigned_keys.map(k => (
                    <div key={k.id} className="p-3 rounded-lg bg-background border border-border flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <div className="flex items-center gap-1.5">
                          <span>{k.key_label}</span>
                          <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${
                            k.status === 'revoked'
                              ? 'bg-rose-500/10 text-rose-500 border border-rose-500/20'
                              : 'bg-emerald-500/10 dark:bg-sky-500/10 text-emerald-600 dark:text-sky-400 border border-emerald-500/20 dark:border-sky-500/20'
                          }`}>
                            {k.status === 'revoked' ? 'REVOKED' : 'ACTIVE'}
                          </span>
                        </div>
                        <span className="font-mono text-muted-foreground text-[10px]">{k.proxy_route_label}</span>
                      </div>
                      <code className={`font-mono text-[10px] bg-secondary/50 px-2 py-0.5 rounded truncate select-all ${
                        k.status === 'revoked' ? 'line-through opacity-60 text-muted-foreground' : 'text-emerald-600 dark:text-sky-400'
                      }`}>
                        {k.virtual_key}
                      </code>
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono pt-1">
                        <span>Status: {k.status === 'revoked' ? 'Blocked' : 'Operational'}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedKeyInstructionsId(expandedKeyInstructionsId === k.id ? null : k.id)}
                            className="px-2 py-0.5 rounded bg-secondary hover:bg-secondary/80 text-foreground border border-border text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <Terminal className="w-3 h-3 text-emerald-400" />
                            <span>{expandedKeyInstructionsId === k.id ? 'Hide Instructions' : 'Setup Instructions'}</span>
                          </button>
                          {k.status === 'revoked' ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => handleReactivateKey(k.id, k.key_label)}
                                className="px-2.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20 text-[10px] font-bold transition-colors cursor-pointer"
                              >
                                Reactivate Key
                              </button>
                              <button
                                onClick={() => handleDeleteKey(k.id, k.key_label)}
                                className="px-2.5 py-0.5 rounded bg-destructive/10 text-destructive border border-destructive/20 hover:bg-destructive/20 text-[10px] font-bold transition-colors cursor-pointer"
                                title="Delete (hide from active lists)"
                              >
                                Delete Key
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => handleRevokeKey(k.id, k.key_label)}
                              className="px-2.5 py-0.5 rounded bg-rose-500/10 text-rose-500 border border-rose-500/20 hover:bg-rose-500/20 text-[10px] font-bold transition-colors cursor-pointer"
                            >
                              Revoke Key
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Setup Instructions Dropdown */}
                      {expandedKeyInstructionsId === k.id && (
                        <div className="pt-2">
                          <SetupInstructionsCard
                            virtualKey={k.virtual_key}
                            provider={k.proxy_route_label || 'openai'}
                            proxyBaseUrl={k.proxy_base_url}
                            title={`Setup Instructions (${k.key_label})`}
                            subtitle={`Configure local environment or IDE for ${k.key_label}`}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Subscriptions */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-primary" />
                <span>Unassigned Subscriptions ({unassigned.assigned_subscriptions.length})</span>
              </h4>
              {unassigned.assigned_subscriptions.length === 0 ? (
                <p className="text-[11px] text-muted-foreground italic py-3">No unassigned subscriptions.</p>
              ) : (
                <div className="space-y-2">
                  {unassigned.assigned_subscriptions.map(s => (
                    <div key={s.id} className="p-3 rounded-lg bg-background border border-border flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-foreground capitalize block">{s.provider}</span>
                        {s.description && <span className="text-[10px] text-muted-foreground italic">{s.description}</span>}
                      </div>
                      <span className="font-mono font-bold text-primary text-xs">
                        ${parseFloat(s.cost_usd || 0).toFixed(2)}/mo
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    )}

    </div>
  );
}
