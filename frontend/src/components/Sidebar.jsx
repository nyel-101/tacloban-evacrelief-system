import React from 'react';
import {
  LayoutDashboard,
  Map,
  Building2,
  Users,
  Package,
  ClipboardList,
  FileCheck2,
  UserCog,
  ShieldCheck,
  KeyRound,
  X,
} from 'lucide-react';

const ROLE_MENUS = {
  admin: [
    {
      title: 'Overview',
      items: [
        { id: 'dashboard', label: 'System Overview', icon: LayoutDashboard },
        { id: 'map', label: 'Hazard & Shelter Map', icon: Map },
      ],
    },
    {
      title: 'Operations',
      items: [
        { id: 'centers', label: 'Evacuation Centers', icon: Building2 },
        { id: 'evacuees', label: 'Evacuee Registry', icon: Users },
        { id: 'inventory', label: 'Relief Inventory', icon: Package },
        { id: 'needs', label: 'Supply Requests', icon: ClipboardList },
        { id: 'distributions', label: 'Distribution Logs', icon: FileCheck2 },
      ],
    },
    {
      title: 'Administration',
      items: [
        { id: 'users', label: 'User Accounts', icon: UserCog, showPendingBadge: true },
        { id: 'security', label: 'Security & Audit', icon: ShieldCheck },
      ],
    },
  ],

  center_coordinator: [
    {
      title: 'Shelter Operations',
      items: [
        { id: 'dashboard', label: 'Shelter Operations', icon: LayoutDashboard },
        { id: 'centers', label: 'Evacuation Centers', icon: Building2 },
        { id: 'evacuees', label: 'Evacuee Registry', icon: Users },
        { id: 'needs', label: 'Supply Requests', icon: ClipboardList },
        { id: 'map', label: 'Hazard & Shelter Map', icon: Map },
      ],
    },
  ],

  relief_coordinator: [
    {
      title: 'Relief & Logistics',
      items: [
        { id: 'dashboard', label: 'Logistics Overview', icon: LayoutDashboard },
        { id: 'inventory', label: 'Relief Inventory', icon: Package },
        { id: 'needs', label: 'Supply Requests', icon: ClipboardList },
        { id: 'distributions', label: 'Distribution Logs', icon: FileCheck2 },
        { id: 'map', label: 'Delivery Route Map', icon: Map },
      ],
    },
  ],

  responder: [
    {
      title: 'Field Monitoring',
      items: [
        { id: 'dashboard', label: 'Field Monitor', icon: LayoutDashboard },
        { id: 'map', label: 'Hazard & Shelter Map', icon: Map },
        { id: 'centers', label: 'Shelter Directory', icon: Building2 },
        { id: 'distributions', label: 'Relief Deliveries', icon: FileCheck2 },
      ],
    },
  ],
};

export default function Sidebar({
  activePage,
  onNavigate,
  user,
  pendingUsersCount = 0,
  onOpenAccountSecurity,
  mobileOpen = false,
  onCloseMobile,
}) {
  const sections = ROLE_MENUS[user.role] || ROLE_MENUS.responder;

  const navContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-56">
      <div className="lg:hidden flex items-center justify-between px-4 py-3 border-b border-slate-200">
        <span className="text-xs font-bold text-slate-800">Menu</span>
        <button type="button" onClick={onCloseMobile} className="p-1 text-slate-500 hover:text-slate-800">
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 py-4 overflow-y-auto space-y-5">
        {sections.map((sec) => (
          <div key={sec.title}>
            <div className="px-4 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {sec.title}
            </div>
            <div className="space-y-0.5">
              {sec.items.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      if (onCloseMobile) onCloseMobile();
                    }}
                    className={`w-full flex items-center justify-between px-4 py-2 text-[13px] transition-colors border-l-[3px] ${
                      isActive
                        ? 'bg-slate-100/90 text-[#0F2942] font-semibold border-[#0F2942]'
                        : 'text-slate-600 font-medium border-transparent hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#0F2942]' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.showPendingBadge && pendingUsersCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                        {pendingUsersCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200 bg-slate-50/70">
        <button
          type="button"
          onClick={() => {
            onOpenAccountSecurity();
            if (onCloseMobile) onCloseMobile();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium text-slate-700 hover:bg-white hover:border-slate-300 border border-transparent transition-colors"
        >
          <KeyRound className="w-3.5 h-3.5 text-slate-500" />
          Account Security &amp; 2FA
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="no-print hidden lg:flex shrink-0">{navContent}</aside>

      {/* Narrow / Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={onCloseMobile} />
          <div className="relative z-10 flex">{navContent}</div>
        </div>
      )}
    </>
  );
}
