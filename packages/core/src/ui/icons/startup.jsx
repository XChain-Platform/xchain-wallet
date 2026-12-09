// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
    ArrowRight as LucideArrowRight,
    DollarSign as LucideDollarSign,
    Handshake as LucideHandshake,
    Menu as LucideMenu,
    QrCode as LucideQrCode,
    Send as LucideSend,
    ThumbsUp as LucideThumbsUp,
    Zap as LucideZap,
} from 'lucide-react';

const ICON_SIZE = 18;
const STROKE_PROPS = {
    width: ICON_SIZE,
    height: ICON_SIZE,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
    'data-xc-icon': '',
    style: { display: 'block' },
};
const DIRECTIONAL_STROKE_PROPS = { ...STROKE_PROPS, 'data-xc-directional': '' };
const LUCIDE_PROPS = {
    size: ICON_SIZE,
    strokeWidth: 2,
    'aria-hidden': 'true',
    focusable: 'false',
    'data-xc-icon': '',
    style: { display: 'block' },
};

export function KeyIcon() { return <svg {...STROKE_PROPS}><circle cx="8" cy="15" r="4" /><path d="M10.85 12.15 19 4" /><path d="m18 5 3 3" /><path d="m15 8 3 3" /></svg>; }
export function BackIcon() { return <svg {...DIRECTIONAL_STROKE_PROPS}><path d="m15 6-6 6 6 6" /></svg>; }
export function SendIcon() { return <LucideSend {...LUCIDE_PROPS} data-xc-directional="" />; }
export function ReceiveIcon() { return <LucideQrCode {...LUCIDE_PROPS} />; }
export function LockIcon() { return <svg {...STROKE_PROPS}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>; }
export function TokenIcon() { return <svg {...STROKE_PROPS}><circle cx="12" cy="12" r="9" /><path d="M12 7v10" /><path d="M9 9.5c0-1 1-1.5 3-1.5s3 .5 3 1.5-1 1.5-3 1.5-3 .5-3 1.5 1 1.5 3 1.5 3-.5 3-1.5" /></svg>; }
export function MarketIcon() { return <svg {...STROKE_PROPS}><path d="M3 20h18" /><rect x="5" y="11" width="3" height="9" /><rect x="11" y="6" width="3" height="14" /><rect x="17" y="14" width="3" height="6" /></svg>; }
export function MessageIcon() { return <svg {...STROKE_PROPS}><path d="M21 12a8 8 0 0 1-11.5 7.2L3 21l1.8-6.5A8 8 0 1 1 21 12Z" /></svg>; }
export function HistoryIcon() { return <svg {...STROKE_PROPS}><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 8v5l3 2" /></svg>; }
export function ContractIcon() { return <svg {...STROKE_PROPS}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /><path d="M8 13h8" /><path d="M8 17h6" /></svg>; }
export function StakeIcon() { return <svg {...STROKE_PROPS}><path d="M4 21V8l8-5 8 5v13" /><path d="M9 21v-7h6v7" /><path d="m12 11 0-3" /></svg>; }
export function MenuIcon() { return <LucideMenu {...LUCIDE_PROPS} />; }
export function ThumbsUpIcon() { return <LucideThumbsUp {...LUCIDE_PROPS} />; }
export function HandshakeIcon() { return <LucideHandshake {...LUCIDE_PROPS} />; }
export function ArrowRightIcon() { return <LucideArrowRight {...LUCIDE_PROPS} data-xc-directional="" />; }
export function XIcon() { return <svg {...STROKE_PROPS}><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></svg>; }
export function TrashIcon() { return <svg {...STROKE_PROPS}><path d="M3 6h18" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="m5 6 1 14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-14" /></svg>; }
export function RefreshIcon() { return <svg {...STROKE_PROPS}><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 4v5h-5" /></svg>; }
export function ForwardIcon() { return <svg {...DIRECTIONAL_STROKE_PROPS}><path d="m9 18 6-6-6-6" /></svg>; }
export function GearIcon() { return <svg {...STROKE_PROPS}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" /></svg>; }
export function EyeIcon() { return <svg {...STROKE_PROPS}><path d="M2 12s3.5-8 10-8 10 8 10 8-3.5 8-10 8S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>; }
export function EyeOffIcon() { return <svg {...STROKE_PROPS}><path d="M9.88 9.88a3 3 0 0 0 4.24 4.24" /><path d="M10.7 5.08A10.4 10.4 0 0 1 12 5c6.5 0 10 8 10 8a17 17 0 0 1-3.36 4.65" /><path d="M6.61 6.61A17 17 0 0 0 2 13s3.5 8 10 8a10.5 10.5 0 0 0 5.39-1.61" /><line x1="2" y1="2" x2="22" y2="22" /></svg>; }
export function LineChartIcon() { return <svg {...STROKE_PROPS}><path d="M3 3v18h18" /><path d="M7 14l4-4 3 3 5-6" /></svg>; }
export function LinkIcon() { return <svg {...STROKE_PROPS}><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></svg>; }
export function HomeIcon() { return <svg {...STROKE_PROPS}><path d="m3 12 9-9 9 9" /><path d="M5 10v10a1 1 0 0 0 1 1h4v-7h4v7h4a1 1 0 0 0 1-1V10" /></svg>; }
export function InfoIcon() { return <svg {...STROKE_PROPS}><circle cx="12" cy="12" r="9" /><line x1="12" y1="11" x2="12" y2="16" /><circle cx="12" cy="8" r="0.5" fill="currentColor" /></svg>; }
export function AlertCircleIcon() { return <svg {...STROKE_PROPS}><circle cx="12" cy="12" r="9" /><line x1="12" y1="7.5" x2="12" y2="13" /><circle cx="12" cy="16.5" r="0.5" fill="currentColor" /></svg>; }
export function CircleCheckIcon() { return <svg {...STROKE_PROPS}><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>; }
export function ZapIcon() { return <LucideZap {...LUCIDE_PROPS} />; }
export function DollarIcon() { return <LucideDollarSign {...LUCIDE_PROPS} />; }
export function UsersIcon() { return <svg {...STROKE_PROPS}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>; }
export function UnlockIcon() { return <svg {...STROKE_PROPS}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7-2.5" /></svg>; }
