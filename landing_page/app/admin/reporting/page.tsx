'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabaseClient';

interface RecipientProfile {
  id: string;
  name: string | null;
  email: string;
  role: string;
  status: string | null;
}

interface ReportRecord {
  id: string;
  recipient_id: string | null;
  recipient_label: string;
  title: string;
  file_path: string;
  file_size: string;
  status: string;
  report_scope?: 'capital' | 'personal' | null;
  created_at: string;
}

export default function AdminReportingPage() {
  const supabase = useMemo(() => createClient(), []);

  const [recipients, setRecipients] = useState<RecipientProfile[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Modal & Form States
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [reportScope, setReportScope] = useState<'capital' | 'personal'>('capital');
  const [selectedRecipientId, setSelectedRecipientId] = useState('');
  const [reportTitle, setReportTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [modalError, setModalError] = useState('');
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const formatRecipientLabel = (user: RecipientProfile) => {
    const prefix = user.role === 'admin' ? 'ADM' : 'CL';
    const shortId = `${prefix}-${user.id.slice(0, 4).toUpperCase()}`;
    const displayName =
      user.name && user.name.trim().length > 0
        ? user.name
        : user.email.split('@')[0];
    const roleTag = user.role === 'admin' ? 'Admin' : 'Client';
    return `${shortId} (${displayName}) — ${roleTag}`;
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');

    const [profilesRes, reportsRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, name, email, role, status')
        .or('status.is.null,status.neq.left')
        .order('role', { ascending: true }),
      supabase
        .from('reports')
        .select('*')
        .order('created_at', { ascending: false }),
    ]);

    if (profilesRes.error) {
      setErrorMsg(`Failed to load users: ${profilesRes.error.message}`);
    } else {
      setRecipients(profilesRes.data || []);
    }

    if (reportsRes.error) {
      setErrorMsg(`Failed to load reports: ${reportsRes.error.message}`);
    } else {
      setReports((reportsRes.data as ReportRecord[]) || []);
    }

    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Drag and Drop Handlers
  const handleDragOver = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const validateAndSetFile = (file: File) => {
    setModalError('');
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setModalError('Only PDF files are allowed.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setModalError('File size must be 10MB or smaller.');
      return;
    }
    setSelectedFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      validateAndSetFile(e.target.files[0]);
    }
  };

  const closeModal = () => {
    setIsUploadModalOpen(false);
    setReportScope('capital');
    setSelectedRecipientId('');
    setReportTitle('');
    setSelectedFile(null);
    setModalError('');
  };

  const canSubmit =
    Boolean(selectedFile) &&
    Boolean(reportTitle.trim()) &&
    (reportScope === 'capital' || Boolean(selectedRecipientId)) &&
    !uploading;

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');

    if (reportScope === 'personal' && !selectedRecipientId) {
      setModalError('Please select a client or admin.');
      return;
    }
    if (!reportTitle.trim()) {
      setModalError('Please enter a report title.');
      return;
    }
    if (!selectedFile) {
      setModalError('Please attach a PDF document.');
      return;
    }

    const recipient =
      reportScope === 'personal'
        ? recipients.find((r) => r.id === selectedRecipientId) || null
        : null;

    if (reportScope === 'personal' && !recipient) {
      setModalError('Selected recipient not found.');
      return;
    }

    setUploading(true);

    try {
      const safeFileName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const fileSizeFormatted = `${(selectedFile.size / 1024 / 1024).toFixed(2)} MB`;

      let folderPrefix = 'capital';
      if (reportScope === 'personal' && recipient) {
        folderPrefix = recipient.id;
      } else {
        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user?.id) folderPrefix = authData.user.id;
      }

      const filePath = `${folderPrefix}/${Date.now()}_${safeFileName}`;
      const recipientLabel =
        reportScope === 'capital'
          ? 'Our Capital — All Clients'
          : formatRecipientLabel(recipient!);

      // 1. Upload PDF to Supabase Storage
      const { error: uploadError } = await supabase.storage
        .from('reports')
        .upload(filePath, selectedFile, {
          contentType: 'application/pdf',
          upsert: false,
        });

      if (uploadError) {
        throw new Error(uploadError.message);
      }

      // 2. Save report metadata in public.reports
      const { data: insertedReport, error: insertError } = await supabase
        .from('reports')
        .insert({
          recipient_id: reportScope === 'capital' ? null : recipient!.id,
          recipient_label: recipientLabel,
          title: reportTitle.trim(),
          file_path: filePath,
          file_size: fileSizeFormatted,
          status: 'Delivered',
          report_scope: reportScope,
        })
        .select()
        .single();

      if (insertError) {
        await supabase.storage.from('reports').remove([filePath]);
        throw new Error(insertError.message);
      }

      if (insertedReport) {
        setReports((prev) => [insertedReport as ReportRecord, ...prev]);
      }

      closeModal();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to upload report.';
      setModalError(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleViewPdf = async (filePath: string) => {
    setErrorMsg('');
    const { data, error } = await supabase.storage
      .from('reports')
      .createSignedUrl(filePath, 60);

    if (error || !data?.signedUrl) {
      setErrorMsg(`Unable to open PDF: ${error?.message || 'Signed URL error'}`);
      return;
    }

    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const handleRevoke = async (report: ReportRecord) => {
    setRevokingId(report.id);
    setErrorMsg('');

    await supabase.storage.from('reports').remove([report.file_path]);

    const { error } = await supabase
      .from('reports')
      .delete()
      .eq('id', report.id);

    if (error) {
      setErrorMsg(`Failed to revoke report: ${error.message}`);
    } else {
      setReports((prev) => prev.filter((item) => item.id !== report.id));
    }

    setRevokingId(null);
  };

  const formatUtcTimestamp = (isoString: string) => {
    const date = new Date(isoString);
    return {
      uploadDate: date.toISOString().slice(0, 10),
      uploadTime: `${date.toISOString().slice(11, 16)} UTC`,
    };
  };

  return (
    <>
      <div className="space-y-6">
        {/* Breadcrumb, Page Header & Actions */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500">Admin Console / Reporting Portal</div>
            <h1 className="mt-1 text-3xl font-semibold text-[#0F766E] tracking-tight">
              Document Distribution
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Publish Our Capital quarterly reports to all Viewers and Investors, or distribute personal PDFs to an individual account.
            </p>
          </div>
          <div className="flex items-center gap-3 self-start sm:self-auto">
            <button
              type="button"
              onClick={fetchData}
              disabled={loading}
              className="rounded-md border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
            >
              {loading ? 'Syncing...' : 'Refresh'}
            </button>
            <button
              type="button"
              onClick={() => setIsUploadModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-md bg-[#0F766E] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#115E59] shadow-sm"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                />
              </svg>
              Upload New Report
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {errorMsg}
          </div>
        )}

        {/* Distribution Ledger Table */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-4 px-6">Target Audience</th>
                  <th className="py-4 px-6">Report Title</th>
                  <th className="py-4 px-6">Timestamp (UTC)</th>
                  <th className="py-4 px-6">Status</th>
                  <th className="py-4 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-6 text-center text-xs text-slate-500">
                      Loading distributed reports...
                    </td>
                  </tr>
                ) : reports.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-6 text-center text-xs text-slate-500">
                      No reports distributed yet. Click &ldquo;Upload New Report&rdquo; to share a PDF.
                    </td>
                  </tr>
                ) : (
                  reports.map((report) => {
                    const { uploadDate, uploadTime } = formatUtcTimestamp(report.created_at);
                    const isCapital = report.report_scope === 'capital';
                    return (
                      <tr key={report.id} className="hover:bg-slate-50/50 transition">
                        <td className="py-4 px-6">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border mb-1 ${
                              isCapital
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {isCapital ? 'Our Capital' : 'Personal'}
                          </span>
                          <div className="font-mono text-xs font-semibold text-slate-700">
                            {isCapital ? 'All Viewers & Investors' : report.recipient_label}
                          </div>
                        </td>
                        <td className="py-4 px-6">
                          <div className="font-medium text-slate-900">{report.title}</div>
                          <div className="text-[11px] text-slate-400">{report.file_size}</div>
                        </td>
                        <td className="py-4 px-6">
                          <div className="font-mono text-xs text-slate-600">{uploadDate}</div>
                          <div className="font-mono text-[10px] text-slate-400">{uploadTime}</div>
                        </td>
                        <td className="py-4 px-6">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                              report.status === 'Viewed'
                                ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                                : 'bg-blue-50 text-blue-600 border border-blue-200'
                            }`}
                          >
                            {report.status}
                          </span>
                        </td>
                        <td className="py-4 px-6 text-right">
                          <button
                            type="button"
                            onClick={() => handleViewPdf(report.file_path)}
                            className="text-[#0F766E] hover:text-[#115E59] text-xs font-bold transition"
                          >
                            View PDF
                          </button>
                          <span className="text-slate-300 mx-2">|</span>
                          <button
                            type="button"
                            disabled={revokingId === report.id}
                            onClick={() => handleRevoke(report)}
                            className="text-slate-400 hover:text-slate-600 text-xs font-bold transition disabled:opacity-50"
                          >
                            {revokingId === report.id ? 'Revoking...' : 'Revoke'}
                          </button>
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

      {/* Upload Modal */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={closeModal} />
          <div className="relative w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <h3 className="text-lg font-bold text-slate-900">Distribute New Report</h3>
              <button
                type="button"
                onClick={closeModal}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            {modalError && (
              <div className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {modalError}
              </div>
            )}

            <form className="space-y-4" onSubmit={handleUploadSubmit}>
              <div>
                <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Report Audience
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReportScope('capital');
                      setSelectedRecipientId('');
                      setModalError('');
                    }}
                    className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                      reportScope === 'capital'
                        ? 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Our Capital (All)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReportScope('personal');
                      setModalError('');
                    }}
                    className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                      reportScope === 'personal'
                        ? 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Personal Client
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {reportScope === 'capital'
                    ? 'Visible to all signed-in Viewers and Investors.'
                    : 'Private to the single selected user account.'}
                </p>
              </div>

              {reportScope === 'personal' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Select Client or Admin ID
                  </label>
                  <select
                    value={selectedRecipientId}
                    onChange={(e) => setSelectedRecipientId(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none focus:ring-1 focus:ring-[#0F766E]"
                  >
                    <option value="">
                      {loading
                        ? 'Loading active users...'
                        : 'Select a registered client or admin...'}
                    </option>
                    {recipients.map((user) => (
                      <option key={user.id} value={user.id}>
                        {formatRecipientLabel(user)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Report Title
                </label>
                <input
                  type="text"
                  value={reportTitle}
                  onChange={(e) => setReportTitle(e.target.value)}
                  placeholder="e.g., Q4 2026 Tier Sheet"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none focus:ring-1 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  PDF Document
                </span>

                {/* Drag and Drop Zone */}
                <label
                  htmlFor="file-upload"
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`mt-1 flex justify-center rounded-md border-2 border-dashed px-6 pt-5 pb-6 transition cursor-pointer ${
                    isDragging ? 'border-[#0F766E] bg-teal-50/70' : 'border-slate-300 hover:border-[#0F766E]'
                  }`}
                >
                  <div className="space-y-1 text-center">
                    {selectedFile ? (
                      <div className="flex flex-col items-center">
                        <svg
                          className="mx-auto h-12 w-12 text-[#0F766E]"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                          />
                        </svg>
                        <p className="mt-2 text-sm font-bold text-slate-900">{selectedFile.name}</p>
                        <p className="text-xs text-slate-500">
                          {(selectedFile.size / 1024 / 1024).toFixed(2)} MB - Click to change
                        </p>
                      </div>
                    ) : (
                      <>
                        <svg
                          className="mx-auto h-12 w-12 text-slate-400"
                          stroke="currentColor"
                          fill="none"
                          viewBox="0 0 48 48"
                        >
                          <path
                            d="M28 8H12a4 4 0 00-4 4v20m32-12v8m0 0v8a4 4 0 01-4 4H12a4 4 0 01-4-4v-4m32-4l-3.172-3.172a4 4 0 00-5.656 0L28 28M8 32l9.172-9.172a4 4 0 015.656 0L28 28m0 0l4 4m4-24h8m-4-4v8m-12 4h.02"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <div className="flex text-sm text-slate-600 justify-center">
                          <span className="font-medium text-rose-600 hover:text-[#0F766E]">Upload a file</span>
                          <p className="pl-1">or drag and drop</p>
                        </div>
                        <p className="text-xs text-slate-500">PDF up to 10MB</p>
                      </>
                    )}

                    <input
                      id="file-upload"
                      name="file-upload"
                      type="file"
                      className="sr-only"
                      accept=".pdf,application/pdf"
                      onChange={handleFileChange}
                    />
                  </div>
                </label>
              </div>

              <div className="mt-6 flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={uploading}
                  className="rounded-md px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!canSubmit}
                  className={`rounded-md px-5 py-2 text-sm font-bold shadow-sm transition ${
                    canSubmit
                      ? 'bg-[#0F766E] text-white hover:bg-[#115E59]'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  {uploading ? 'Uploading...' : 'Secure Upload'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}