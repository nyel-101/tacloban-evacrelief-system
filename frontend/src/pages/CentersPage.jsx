import React, { useState } from 'react';
import { Building2, Plus, MapPin, Phone, User, Edit2, Trash2, ExternalLink } from 'lucide-react';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import LeafletMap from '../components/LeafletMap';
import { apiRequest } from '../api/client';

const EMPTY_FORM = {
  name: '',
  barangay: '',
  address: '',
  capacity: 150,
  latitude: 11.2428,
  longitude: 125.002,
  manager_name: '',
  contact_number: '',
  status: 'Open',
};

export default function CentersPage({ centers, user, onRefresh, onNotify }) {
  const canManage = ['admin', 'center_coordinator'].includes(user.role);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [geocoding, setGeocoding] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  function openAddModal() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  }

  function openEditModal(center) {
    setEditingId(center.id);
    setForm({
      name: center.name,
      barangay: center.barangay,
      address: center.address,
      capacity: center.capacity,
      latitude: center.latitude,
      longitude: center.longitude,
      manager_name: center.manager_name,
      contact_number: center.contact_number,
      status: center.status,
    });
    setModalOpen(true);
  }

  async function handlePickOnMap(lat, lng) {
    setForm((prev) => ({
      ...prev,
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6)),
    }));
    setGeocoding(true);
    try {
      const geo = await apiRequest(`/api/integrations/geo/reverse-geocode?lat=${lat}&lng=${lng}`);
      setForm((prev) => ({
        ...prev,
        latitude: geo.latitude,
        longitude: geo.longitude,
        barangay: geo.barangay,
        address: geo.address,
      }));
      onNotify(`Address auto-filled via Nominatim API (${geo.latency_ms} ms)`, 'success');
    } catch {
      // keep coordinates
    } finally {
      setGeocoding(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        capacity: parseInt(form.capacity, 10),
        latitude: parseFloat(form.latitude),
        longitude: parseFloat(form.longitude),
      };
      if (editingId) {
        await apiRequest(`/api/centers/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        onNotify('Evacuation center updated successfully.', 'success');
      } else {
        await apiRequest('/api/centers', { method: 'POST', body: JSON.stringify(payload) });
        onNotify('Evacuation center registered successfully.', 'success');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(center) {
    if (!window.confirm(`Delete evacuation center "${center.name}"?`)) return;
    try {
      await apiRequest(`/api/centers/${center.id}`, { method: 'DELETE' });
      onNotify('Evacuation center deleted.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Evacuation Centers</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Occupancy counts are automatically computed from active checked-in evacuees in real time.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Register Evacuation Center
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {centers.map((c) => {
          const barColor =
            c.occupancy_pct >= 100
              ? 'bg-rose-600'
              : c.occupancy_pct >= 80
              ? 'bg-amber-500'
              : 'bg-emerald-600';
          return (
            <div key={c.id} className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 truncate">{c.name}</h3>
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{c.barangay}</span>
                      </p>
                    </div>
                  </div>
                  <StatusBadge value={c.occupancy_status} />
                </div>

                <p className="text-xs text-slate-600 mt-3 line-clamp-2">{c.address}</p>

                <div className="mt-4 p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="text-slate-600">Current Occupancy (Auto)</span>
                    <span className="font-bold text-slate-900">
                      {c.current_occupancy} / {c.capacity} ({c.occupancy_pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden mt-2">
                    <div className={`h-full ${barColor}`} style={{ width: `${Math.min(100, c.occupancy_pct)}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5 tabular-nums">
                    <span>{c.families_count} registered families</span>
                    <span>{c.available_slots} slots available</span>
                  </div>
                </div>

                <div className="mt-3 space-y-1 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>Manager: {c.manager_name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span className="tabular-nums">{c.contact_number}</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${c.latitude},${c.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                >
                  GPS Pin
                  <ExternalLink className="w-3 h-3" />
                </a>

                <div className="flex items-center gap-2">
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200"
                    >
                      <Edit2 className="w-3 h-3" /> Edit
                    </button>
                  )}
                  {user.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => handleDelete(c)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Update Evacuation Center' : 'Register New Evacuation Center'}
        subtitle="Click anywhere on the map below to auto-fill Barangay, Address, and GPS coordinates via Nominatim API."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Select Location on Map (Nominatim Auto-Geocode)</span>
              {geocoding && <span className="text-blue-600 font-medium">Resolving address via API...</span>}
            </div>
            <LeafletMap
              centers={centers}
              pickedLocation={{ lat: Number(form.latitude), lng: Number(form.longitude) }}
              onMapClick={handlePickOnMap}
              height="220px"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Center Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Sagkahan National High School"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Barangay *</label>
              <input
                type="text"
                required
                value={form.barangay}
                onChange={(e) => setForm({ ...form, barangay: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Address *</label>
              <input
                type="text"
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Maximum Capacity (Persons) *</label>
              <input
                type="number"
                required
                min="1"
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Operational Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="Open">Open</option>
                <option value="Standby">Standby</option>
                <option value="Closed">Closed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Designated Center Manager *</label>
              <input
                type="text"
                required
                value={form.manager_name}
                onChange={(e) => setForm({ ...form, manager_name: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Number *</label>
              <input
                type="text"
                required
                value={form.contact_number}
                onChange={(e) => setForm({ ...form, contact_number: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Latitude</label>
              <input
                type="number"
                step="any"
                required
                value={form.latitude}
                onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-slate-50 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Longitude</label>
              <input
                type="number"
                step="any"
                required
                value={form.longitude}
                onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-slate-50 tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] disabled:bg-blue-400"
            >
              {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Register Center'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
