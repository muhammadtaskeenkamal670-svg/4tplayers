const cardsFeed = document.getElementById('cardsFeed');
const addListingBtn = document.getElementById('addListing');
const listingModal = document.getElementById('listingModal');
const listingForm = document.getElementById('listingForm');
const cancelListing = document.getElementById('cancelListing');
const uploadZone = document.getElementById('uploadZone');
const fileInput = document.getElementById('l_files');
const preview = document.getElementById('preview');

let selectedFiles = [];

// File upload handling
uploadZone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', handleFileSelect);
uploadZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadZone.style.borderColor = 'var(--accent)';
});
uploadZone.addEventListener('dragleave', () => {
  uploadZone.style.borderColor = 'rgba(94, 234, 212, 0.3)';
});
uploadZone.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadZone.style.borderColor = 'rgba(94, 234, 212, 0.3)';
  handleFileSelect({ target: { files: e.dataTransfer.files } });
});

function handleFileSelect(e) {
  const files = Array.from(e.target.files);
  selectedFiles = files.slice(0, 8); // Max 8 files
  renderPreview();
}

function renderPreview() {
  preview.innerHTML = '';
  selectedFiles.forEach((file, idx) => {
    const url = URL.createObjectURL(file);
    const div = document.createElement('div');
    div.className = 'preview-item';
    const isVideo = file.type.startsWith('video');
    div.innerHTML = `
      ${isVideo ? `<video src="${url}" muted></video>` : `<img src="${url}" alt="preview">`}
      <button type="button" class="preview-remove" data-idx="${idx}">×</button>
    `;
    div.querySelector('.preview-remove').addEventListener('click', (e) => {
      e.preventDefault();
      selectedFiles.splice(idx, 1);
      renderPreview();
    });
    preview.appendChild(div);
  });
}

function fileToBase64(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result);
  });
}

async function uploadFiles() {
  if (selectedFiles.length === 0) return [];
  
  const base64Files = await Promise.all(selectedFiles.map(fileToBase64));
  const token = localStorage.getItem('4tp_token');
  
  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ files: base64Files })
  });
  
  if (!res.ok) throw new Error('Upload failed');
  const { urls } = await res.json();
  return urls;
}

function rankWeight(rank) {
  const order = { 'Bronze': 10, 'Silver': 20, 'Gold': 30, 'Platinum': 40, 'Diamond': 50 };
  return order[rank] || 0;
}

async function fetchListings() {
  try {
    const res = await fetch('/api/listings?sort=rank');
    return await res.json();
  } catch (err) {
    return [];
  }
}

function renderCard(l) {
  const el = document.createElement('article');
  el.className = 'social-card';
  el.dataset.id = l.id;
  
  const sellerInitial = l.seller?.charAt(0).toUpperCase() || 'U';
  const sellerName = l.seller?.split('@')[0] || 'Seller';
  
  // Build gallery
  let galleryHTML = '<div class="gallery">';
  if (l.media && l.media.length > 0) {
    const mainMedia = l.media[0];
    const isMainVideo = mainMedia.endsWith('.mp4');
    galleryHTML += `<div class="gallery-item gallery-main">${isMainVideo ? `<video src="${mainMedia}" controls playsinline></video>` : `<img src="${mainMedia}" alt="main">`}</div>`;
    
    if (l.media.length > 1) {
      galleryHTML += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(80px,1fr));gap:0.5rem;">';
      l.media.slice(1, 8).forEach((media) => {
        const isVideo = media.endsWith('.mp4');
        galleryHTML += `<div class="gallery-item gallery-thumb">${isVideo ? `<video src="${media}" muted></video>` : `<img src="${media}" alt="thumb">`}</div>`;
      });
      galleryHTML += '</div>';
    }
  } else {
    galleryHTML += '<div class="gallery-item gallery-main" style="display:flex;align-items:center;justify-content:center;color:var(--muted);">📸 No images</div>';
  }
  galleryHTML += '</div>';
  
  el.innerHTML = `
    ${l.sold ? '<div class="sold-badge">SOLD</div>' : ''}
    
    <div class="card-header">
      <div class="seller-info">
        <div class="seller-avatar">${sellerInitial}</div>
        <div>
          <div class="seller-name">${sellerName}</div>
          <div class="seller-email">${l.seller}</div>
        </div>
      </div>
      <div class="card-rank-badge">${l.rank}</div>
    </div>
    
    ${galleryHTML}
    
    <div class="card-content">
      <div class="card-title">
        <span>${l.title}</span>
        <div class="price-badge">$${Number(l.price).toFixed(2)}</div>
      </div>
      
      <div class="card-meta">
        <div class="meta-item">
          <div class="meta-label">Game</div>
          <div class="meta-value">${l.game}</div>
        </div>
        <div class="meta-item">
          <div class="meta-label">Rank</div>
          <div class="meta-value">${l.rank}</div>
        </div>
        <div class="meta-item">
          <div class="meta-label">Status</div>
          <div class="meta-value">${l.sold ? 'SOLD' : 'ACTIVE'}</div>
        </div>
      </div>
      
      ${l.description ? `<div class="card-desc">${l.description}</div>` : ''}
      
      ${l.accountNumber ? `
        <div class="account-details">
          <div style="color:var(--muted);font-size:0.85rem;margin-bottom:0.5rem;">📱 Account Info</div>
          <div class="detail-row">
            <div class="detail-label">UID / Account Number</div>
            <div class="detail-value">${l.accountNumber}</div>
          </div>
        </div>
      ` : ''}
      
      ${l.contact || l.contact2 ? `
        <div class="contact-section">
          <div style="color:var(--muted);font-size:0.85rem;margin-bottom:0.5rem;">📞 Contact Seller</div>
          ${l.contact ? `<div class="detail-row"><div class="detail-label">Phone</div><div class="detail-value"><a href="tel:${l.contact}" style="color:var(--accent)">${l.contact}</a></div></div>` : ''}
          ${l.contact2 ? `<div class="detail-row"><div class="detail-label">WhatsApp</div><div class="detail-value"><a href="https://wa.me/${l.contact2.replace(/\D/g, '')}" target="_blank" style="color:var(--accent)">Message</a></div></div>` : ''}
        </div>
      ` : ''}
      
      <div class="card-actions">
        ${!l.sold ? `<button class="cta-button" data-action="buy">Buy Now</button>` : ''}
        ${!l.sold ? `<button class="ghost-button" data-action="remove">Mark Sold</button>` : ''}
      </div>
    </div>
  `;
  
  el.addEventListener('click', async (e) => {
    const action = e.target.dataset.action;
    if (!action) return;
    
    const id = el.dataset.id;
    
    if (action === 'remove') {
      if (!confirm('Mark this listing as sold and remove?')) return;
      const token = localStorage.getItem('4tp_token');
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      await fetch(`/api/listings/${id}`, { method: 'DELETE', headers });
      loadAndRender();
    }
    
    if (action === 'buy') {
      alert('Contact the seller using the phone or WhatsApp info above!');
    }
  });
  
  return el;
}

async function loadAndRender() {
  const list = await fetchListings();
  list.sort((a, b) => rankWeight(b.rank) - rankWeight(a.rank));
  cardsFeed.innerHTML = '';
  list.forEach(l => cardsFeed.appendChild(renderCard(l)));
}

addListingBtn.addEventListener('click', () => {
  selectedFiles = [];
  preview.innerHTML = '';
  listingForm.reset();
  listingModal.classList.add('active');
});

cancelListing.addEventListener('click', () => {
  listingModal.classList.remove('active');
});

listingModal.addEventListener('click', (e) => {
  if (e.target === listingModal) {
    listingModal.classList.remove('active');
  }
});

listingForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  
  const token = localStorage.getItem('4tp_token');
  if (!token) {
    alert('Please sign in first');
    return;
  }
  
  try {
    let mediaUrls = [];
    if (selectedFiles.length > 0) {
      mediaUrls = await uploadFiles();
    }
    
    const payload = {
      title: document.getElementById('l_title').value,
      price: Number(document.getElementById('l_price').value),
      game: document.getElementById('l_game').value,
      rank: document.getElementById('l_rank').value,
      contact: document.getElementById('l_contact').value,
      contact2: document.getElementById('l_contact2').value,
      description: document.getElementById('l_description').value,
      accountNumber: document.getElementById('l_accountNumber').value,
      media: mediaUrls
    };
    
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    };
    
    const res = await fetch('/api/listings', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    
    if (res.ok) {
      listingModal.classList.remove('active');
      listingForm.reset();
      selectedFiles = [];
      preview.innerHTML = '';
      loadAndRender();
    } else {
      const err = await res.json();
      alert(err.error || 'Failed to create listing');
    }
  } catch (err) {
    alert('Error: ' + err.message);
  }
});

// Initial load
loadAndRender();
