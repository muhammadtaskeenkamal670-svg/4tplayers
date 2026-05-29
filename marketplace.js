// Marketplace UI with safe DOM checks
(function(){
  const cardsGrid = document.getElementById('cardsGrid');
  const addListingBtn = document.getElementById('addListing');
  const listingModal = document.getElementById('listingModal');
  const listingForm = document.getElementById('listingForm');
  const cancelListing = document.getElementById('cancelListing');

  async function fetchListings() {
    try {
      const res = await fetch('/api/listings');
      const data = await res.json();
      return data;
    } catch (err) {
      return [];
    }
  }

  function rankWeight(rank){
    const order = { 'Bronze': 10, 'Silver': 20, 'Gold': 30, 'Platinum': 40, 'Diamond': 50 };
    return order[rank] || 0;
  }

  function renderCard(l){
    const el = document.createElement('article');
    el.className = 'card';
    el.dataset.id = l.id;
    const mediaUrl = (l.media && l.media[0]) || 'imgs/logo-pubg.jpg';
    el.innerHTML = `
      ${l.sold ? '<div class="sold-badge">SOLD</div>' : ''}
      <div class="media">${mediaUrl.endsWith('.mp4') ? `<video src="${mediaUrl}" muted loop playsinline style="height:100%;width:100%;object-fit:cover"></video>` : `<img src="${mediaUrl}" alt="media">`}</div>
      <h4>${l.title} <span class="tag-rank">${l.rank||''}</span></h4>
      <div class="meta">${l.game} • ${l.price ? '$'+Number(l.price).toFixed(2):''}</div>
      <div class="overlay">
        <div style="color:#fff;font-size:0.95rem;margin-bottom:0.6rem">${l.description || ''}</div>
        <div style="display:flex;gap:0.5rem;justify-content:space-between;align-items:center">
          <div style="font-size:0.85rem;color:var(--muted)">Contact: ${l.contact || '—'}</div>
          <div>
            ${l.sold ? '' : `<button data-action="buy" class="cta-button">Buy</button>`}
            ${l.sold ? '' : `<button data-action="remove" class="ghost-button">Remove</button>`}
          </div>
        </div>
      </div>
    `;

    // action handlers
    el.addEventListener('click', async (e)=>{
      const action = e.target.dataset.action;
      if (!action) return;
      const id = el.dataset.id;
      if (action === 'remove') {
        // mark sold/delete
        if (!confirm('Remove this card (mark as sold)?')) return;
        const token = localStorage.getItem('4tp_token');
        const headers = { 'Content-Type':'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        await fetch(`/api/listings/${id}`, { method: 'DELETE', headers });
        loadAndRender();
      }
      if (action === 'buy') {
        alert('Use the platform order flow to reserve and pay for this listing.');
      }
    });

    return el;
  }

  async function loadAndRender(){
    const list = await fetchListings();
    // compute ranking sort: higher rank first
    list.sort((a,b)=> rankWeight(b.rank) - rankWeight(a.rank));
    if (!cardsGrid) return;
    cardsGrid.innerHTML = '';
    list.forEach(l=> cardsGrid.appendChild(renderCard(l)));
  }

  if (addListingBtn && listingModal) {
    addListingBtn.addEventListener('click', ()=> listingModal.style.display = 'grid');
  }
  if (cancelListing && listingModal) {
    cancelListing.addEventListener('click', ()=> listingModal.style.display = 'none');
  }

  if (listingForm) {
    listingForm.addEventListener('submit', async (e)=>{
      e.preventDefault();
      const payload = {
        title: document.getElementById('l_title') ? document.getElementById('l_title').value : '',
        price: Number(document.getElementById('l_price') ? document.getElementById('l_price').value : 0),
        game: document.getElementById('l_game') ? document.getElementById('l_game').value : '',
        rank: document.getElementById('l_rank') ? document.getElementById('l_rank').value : '',
        contact: document.getElementById('l_contact') ? document.getElementById('l_contact').value : '',
        media: (document.getElementById('l_media') ? document.getElementById('l_media').value : '').split(',').map(s=>s.trim()).filter(Boolean),
        description: document.getElementById('l_description') ? document.getElementById('l_description').value : ''
      };

      const token = localStorage.getItem('4tp_token');
      const headers = { 'Content-Type':'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/listings', { method: 'POST', headers, body: JSON.stringify(payload) });
      if (res.ok) {
        if (listingModal) listingModal.style.display = 'none';
        listingForm.reset();
        loadAndRender();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to create listing');
      }
    });
  }

  // initial load
  loadAndRender();
})();
