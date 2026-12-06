const icons={
 bookmark:'<path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.5 6.3-.9Z"/>',
 star:'<path d="m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6Z"/>',
 logo:'<path d="m14 3 1.7 5.3L21 10l-5.3 1.7L14 17l-1.7-5.3L7 10l5.3-1.7Z"/><path d="m7 13 .9 2.5 2.6 1-2.6.9L7 20l-.9-2.6-2.6-.9 2.6-1Z"/><path d="M2.3 16.4c-1.5 5.4 12.4 1.5 19.2-6.5"/>',
 chat:'<path d="M21 11.5a8 8 0 0 1-8 8H8l-5 2 1.2-4.8A8 8 0 0 1 3 12V9a6 6 0 0 1 6-6h5a7 7 0 0 1 7 7Z"/><path d="M8 9h8M8 13h5"/>',
 users:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2m0-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 4 5"/>',
 book:'<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M5 17h15M9 7h7M9 11h5"/>',
 external:'<path d="M14 3h7v7m0-7L11 13M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
 globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
 inbox:'<path d="m3 13 3-8h12l3 8v6H3Z"/><path d="M3 13h5l2 3h4l2-3h5"/>',
 chevron:'<path d="m9 5 7 7-7 7"/>',back:'<path d="m15 5-7 7 7 7"/>',down:'<path d="m6 9 6 6 6-6"/>',
 calendar:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
 translate:'<path d="M2 6h12M8 3v3m4 0c-1 5-4 8-9 11m2-8c1 3 3 5 6 7m2 5 4.5-11L22 21m-7-3h5"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
 sparkle:'<path d="m10 4 2.1 6L18 12l-5.9 2L10 20l-2.1-6L2 12l5.9-2ZM19 2l.8 2.2L22 5l-2.2.8L19 8l-.8-2.2L16 5l2.2-.8Z"/>',
 check:'<path d="m5 12 4 4L19 6"/>',send:'<path d="m21 3-6 18-4-8-8-4Z"/><path d="m11 13 10-10"/>',
 arrow:'<path d="M4 12h15m-5-5 5 5-5 5"/>',use:'<path d="M19 5v6a4 4 0 0 1-4 4H4m5-5-5 5 5 5"/>',
 layers:'<path d="m3 8 9-5 9 5-9 5Zm0 5 9 5 9-5m-18 5 9 5 9-5"/>',
 panel:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
 close:'<path d="m6 6 12 12m0-12L6 18"/>',tag:'<path d="M3 4h8l10 10-7 7L3 10Z"/><circle cx="7" cy="7.5" r=".6"/>',
 head:'<path d="M3 14v-3a9 9 0 0 1 18 0v4m-4 6c3 0 4-2 4-5"/><rect x="3" y="11" width="4" height="7" rx="1.5"/><rect x="17" y="11" width="4" height="7" rx="1.5"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',
 refresh:'<path d="M20 10a8 8 0 1 0-1.5 8M20 4v6h-6"/>',user:'<circle cx="12" cy="8" r="3.5"/><path d="M4 21v-2a7 7 0 0 1 7-7h2a7 7 0 0 1 7 7v2"/>',
 copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
 mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>'
};
function ic(name,size=18){return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(icons[name]||'')+'</svg>'}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function flag(){return '<span class="flag" aria-label="일본"></span>'}
function logo(){return '<span class="brandmark">'+ic('logo',29)+'</span>'}
