'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabaseClient';

interface ProfileUser {
  id: string;
  name: string | null;
  email: string;
  role: string;
  capital: number | null;
  status: string;
}

export default function AdminManagementPage() {
  const supabase = createClient();

  const [users, setUsers] = useState<ProfileUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCapitalValue, setEditCapitalValue] = useState<string>('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');

    const { data, error } = await supabase
      .from('profiles')
      .select('id, name, email, role, capital, status')
      .neq('status', 'left')
      .order('role', { ascending: true });

    if (error) {
      setErrorMsg(error.message);
    } else {
      setUsers(data || []);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const startEditing = (e: React.MouseEvent, user: ProfileUser) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    setEditingId(user.id);
    setEditCapitalValue((user.capital ?? 0).toString());
  };

  const saveCapital = async (
    e: React.MouseEvent | React.KeyboardEvent,
    id: string
  ) => {
    e.stopPropagation();
    const parsed = parseFloat(editCapitalValue);
    const newCapital = isNaN(parsed) ? 0 : parsed;

    setSavingId(id);
    setErrorMsg('');

    const { error } = await supabase
      .from('profiles')
      .update({ capital: newCapital })
      .eq('id', id);

    if (error) {
      setErrorMsg(`Failed to update capital: ${error.message}`);
    } else {
      setUsers((prev) =>
        prev.map((user) =>
          user.id === id ? { ...user, capital: newCapital } : user
        )
      );
      setEditingId(null);
    }
    setSavingId(null);
  };

  const handleDeleteUser = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    setErrorMsg('');

    const { error } = await supabase
      .from('profiles')
      .update({ status: 'left' })
      .eq('id', id);

    if (error) {
      setErrorMsg(`Failed to remove user: ${error.message}`);
    } else {
      setUsers((prev) => prev.filter((user) => user.id !== id));
      if (selectedUserId === id) setSelectedUserId(null);
      setConfirmDeleteId(null);
    }
    setDeletingId(null);
  };

  const formatDisplayId = (user: ProfileUser) => {
    const prefix = user.role === 'admin' ? 'ADM' : 'CL';
    return `${prefix}-${user.id.slice(0, 4).toUpperCase()}`;
  };

  const getDisplayName = (user: ProfileUser) => {
    if (user.name && user.name.trim().length > 0) return user.name;
    return user.email ? user.email.split('@')[0] : 'Unnamed User';
  };

  const selectedUser = users.find((u) => u.id === selectedUserId) || null;

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">Admin Console / User Management</div>
          <h1 className="mt-1 text-3xl font-normal text-[#0F766E] font-semibold tracking-tight">
            System Entities &amp; Capital Allocation
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage administrative access, adjust client capital deposits, or click any client row to mark them as left.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchUsers}
          disabled={loading}
          className="self-start sm:self-auto rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? 'Syncing...' : 'Refresh Users'}
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-slate-300 bg-rose-50 px-4 py-3 text-xs text-slate-800">
          {errorMsg}
        </div>
      )}

      {/* Contextual Action Bar when a Client Row is Clicked */}
      {selectedUser && selectedUser.role !== 'admin' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100 px-5 py-3 text-xs">
          <div className="text-slate-700">
            Selected client:{' '}
            <span className="font-bold text-slate-900">{getDisplayName(selectedUser)}</span>{' '}
            <span className="text-slate-500">({selectedUser.email})</span>
          </div>
          <div className="flex items-center gap-3">
            {confirmDeleteId === selectedUser.id ? (
              <>
                <span className="font-semibold text-slate-800">Remove this user from dashboard?</span>
                <button
                  type="button"
                  disabled={deletingId === selectedUser.id}
                  onClick={(e) => handleDeleteUser(e, selectedUser.id)}
                  className="rounded-md bg-[#0F766E] px-3 py-1.5 font-bold text-white transition hover:bg-[#115E59] disabled:opacity-50"
                >
                  {deletingId === selectedUser.id ? 'Removing...' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteId(null);
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingId(null);
                    setConfirmDeleteId(selectedUser.id);
                  }}
                  className="rounded-md bg-[#0F766E] px-3 py-1.5 font-bold text-white shadow-sm transition hover:bg-[#115E59]"
                >
                  Delete User
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedUserId(null)}
                  className="text-slate-500 hover:text-slate-700 font-semibold"
                >
                  Deselect
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Management Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-4 px-6">ID</th>
                <th className="py-4 px-6">Name</th>
                <th className="py-4 px-6">Email Address</th>
                <th className="py-4 px-6 text-center">Role</th>
                <th className="py-4 px-6 text-right">Invested Capital</th>
                <th className="py-4 px-6 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 px-6 text-center text-xs text-slate-500">
                    Loading users from Supabase...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-6 text-center text-xs text-slate-500">
                    No active user profiles found.
                  </td>
                </tr>
              ) : (
                users.map((user) => {
                  const isSelected = selectedUserId === user.id;
                  const isClient = user.role !== 'admin';

                  return (
                    <tr
                      key={user.id}
                      onClick={() => {
                        if (!isClient) return;
                        setSelectedUserId((prev) => (prev === user.id ? null : user.id));
                        setConfirmDeleteId(null);
                      }}
                      className={`transition ${
                        isClient ? 'cursor-pointer' : ''
                      } ${
                        isSelected
                          ? 'bg-teal-50/50'
                          : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td
                        title={user.id}
                        className="py-4 px-6 font-mono font-semibold text-slate-700"
                      >
                        {formatDisplayId(user)}
                      </td>
                      <td className="py-4 px-6 font-bold text-slate-900">
                        {getDisplayName(user)}
                      </td>
                      <td className="py-4 px-6 text-slate-600">{user.email}</td>
                      <td className="py-4 px-6 text-center">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                            user.role === 'admin'
                              ? 'bg-rose-50 text-[#0F766E] border border-slate-300'
                              : 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                          }`}
                        >
                          {user.role}
                        </span>
                      </td>

                      {/* Editable Capital Column */}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        className="py-4 px-6 text-right font-mono"
                      >
                        {user.role === 'admin' ? (
                          <span className="text-slate-400">N/A</span>
                        ) : editingId === user.id ? (
                          <div className="flex items-center justify-end gap-2">
                            <span className="text-slate-500">$</span>
                            <input
                              type="number"
                              className="w-28 rounded border border-teal-400 px-2 py-1 text-right text-sm focus:outline-none focus:ring-1 focus:ring-[#0F766E]"
                              value={editCapitalValue}
                              onChange={(e) => setEditCapitalValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveCapital(e, user.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              autoFocus
                            />
                          </div>
                        ) : (
                          <span className="font-extrabold text-slate-900">
                            ${(user.capital ?? 0).toLocaleString()}
                          </span>
                        )}
                      </td>

                      {/* Actions Column */}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        className="py-4 px-6 text-center"
                      >
                        {isClient && (
                          <>
                            {editingId === user.id ? (
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  disabled={savingId === user.id}
                                  onClick={(e) => saveCapital(e, user.id)}
                                  className="text-emerald-600 hover:text-emerald-800 text-[11px] font-bold uppercase tracking-wider transition disabled:opacity-50"
                                >
                                  {savingId === user.id ? 'Saving...' : 'Save'}
                                </button>
                                <span className="text-slate-300">|</span>
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  className="text-slate-400 hover:text-slate-600 text-[11px] font-bold uppercase tracking-wider transition"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : confirmDeleteId === user.id ? (
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  disabled={deletingId === user.id}
                                  onClick={(e) => handleDeleteUser(e, user.id)}
                                  className="text-[#0F766E] hover:text-[#115E59] text-[11px] font-bold uppercase tracking-wider transition disabled:opacity-50"
                                >
                                  {deletingId === user.id ? 'Removing...' : 'Confirm'}
                                </button>
                                <span className="text-slate-300">|</span>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-slate-400 hover:text-slate-600 text-[11px] font-bold uppercase tracking-wider transition"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-center gap-3">
                                <button
                                  type="button"
                                  onClick={(e) => startEditing(e, user)}
                                  className="text-[#0F766E] hover:text-[#115E59] text-[11px] font-bold uppercase tracking-wider transition"
                                >
                                  Edit Capital
                                </button>
                                <span className="text-slate-300">|</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingId(null);
                                    setConfirmDeleteId(user.id);
                                  }}
                                  className="text-slate-500 hover:text-[#0F766E] text-[11px] font-bold uppercase tracking-wider transition"
                                >
                                  Delete
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}