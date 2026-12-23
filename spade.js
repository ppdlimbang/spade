let backendApi = null;
try { backendApi = await import('./backend-client.js?v=edit-images-20261223'); }
catch (err) { console.warn('Supabase backend tidak dapat dimuatkan.', err); }
(function() {
  var isGasMode = typeof google !== "undefined" && !!google.script?.run;
  var isSupabaseMode = !!backendApi && !isGasMode;
  var authUser = null;
  var isStaffUser = false;
  var authCheckVersion = 0;
  var SECTOR_ORDER = [
    "Sektor Pengurusan", "Sektor Perancangan", "Sektor Pembelajaran",
    "Sektor Pengurusan Sekolah", "Sektor Pembangunan Murid",
    "Sektor Psikologi dan Kaunseling", "Sektor Pentaksiran dan Peperiksaan",
    "PTIS", "Unit Infrastruktur", "Unit Kewangan", "Kelab Rekreasi"
  ];

  var QUARTERS = [
    { key: "Q1", vol: "EDISI 01", months: "JANUARI — MAC", monthNums: [1, 2, 3], primary: "#4338ca", dark: "#1e1b4b", soft: "#eef2ff" },
    { key: "Q2", vol: "EDISI 02", months: "APRIL — JUN", monthNums: [4, 5, 6], primary: "#0f766e", dark: "#134e4a", soft: "#f0fdfa" },
    { key: "Q3", vol: "EDISI 03", months: "JULAI — SEPTEMBER", monthNums: [7, 8, 9], primary: "#b45309", dark: "#451a03", soft: "#fffbeb" },
    { key: "Q4", vol: "EDISI 04", months: "OKTOBER — DISEMBER", monthNums: [10, 11, 12], primary: "#9f1239", dark: "#4c0519", soft: "#fff1f2" }
  ];

  var FALLBACK_IMG = "https://images.unsplash.com/photo-1523580494863-6f3031224c94?auto=format&fit=crop&w=1000&q=80";
  var allRecords = [];
  var allFeedback = [];
  var pendingImages = [];
  var imageProcessing = false;
  var carouselIdx = 0;
  var carouselTimer = null;
  var activeMagContext = null;

  function extractDriveId(url) {
    if (!url) return "";
    var m = url.match(/[?&]id=([a-zA-Z0-9_-]{20,})/) || url.match(/\/d\/([a-zA-Z0-9_-]{20,})/);
    return m ? m[1] : "";
  }

  function parseImages(picStr) {
    if (!picStr) return [];
    return String(picStr).split(/\n|,(?=\s*https?:\/\/)/).map(function(s) { return s.trim(); }).filter(Boolean).map(function(url) {
      var id = extractDriveId(url);
      return id ? ("https://lh3.googleusercontent.com/d/" + id + "=w1200") : url;
    });
  }

  function esc(str) {
    return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function showStatus(msg, type) {
    var el = document.getElementById("statusBanner");
    if (!el) return;
    if (/Akaun ini belum diberikan akses staf|Semak jadual staff dalam Supabase/i.test(String(msg || ""))) msg = "";
    if (!msg) { el.className = "status-banner"; el.textContent = ""; return; }
    el.className = "status-banner " + (type || "info");
    el.textContent = msg;
  }

  window.switchTab = function(tabId) {
    var files = { feed: "index.html", pengisian: "pengisian.html", tetapan: "tetapan.html?v=edit-images-20261223", analitik: "analitik.html", muatturun: "muat-turun.html", kenali: "kenali.html" };
    window.location.href = files[tabId] || "index.html";
  };

  function populateSelects() {
    var extras = [];
    allRecords.forEach(function(r) {
      if (r.sektor && SECTOR_ORDER.indexOf(r.sektor) === -1 && extras.indexOf(r.sektor) === -1) extras.push(r.sektor);
    });
    var fullSecs = SECTOR_ORDER.concat(extras);
    ["feedSector", "adminSector", "expSector", "fSektor", "eSektor"].forEach(function(id) {
      var el = document.getElementById(id);
      if (!el) return;
      var keepAll = (id === "feedSector" || id === "adminSector" || id === "expSector");
      el.innerHTML = keepAll ? '<option value="ALL">Semua Sektor / Unit</option>' : "";
      fullSecs.forEach(function(sec) {
        var opt = document.createElement("option");
        opt.value = sec; opt.textContent = sec;
        el.appendChild(opt);
      });
    });

    var years = [];
    allRecords.forEach(function(r) {
      var y = (r.mula || "").slice(0, 4);
      if (/^\d{4}$/.test(y) && years.indexOf(y) === -1) years.push(y);
    });
    years.sort().reverse();
    if (!years.length) years.push(String(new Date().getFullYear()));

    ["feedYear", "expYear"].forEach(function(id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.innerHTML = '<option value="ALL">Semua Tahun</option>' + years.map(function(y) { return '<option value="' + y + '">' + y + '</option>'; }).join("");
    });
    var by = document.getElementById("bookYearSelect");
    if (by) by.innerHTML = years.map(function(y) { return '<option value="' + y + '">Tahun ' + y + '</option>'; }).join("");
    window.renderOPRRecordOptions();
  }

  window.renderOPRRecordOptions = function() {
    var recordSelect = document.getElementById("expRecord");
    if (!recordSelect) return;
    var sectorSelect = document.getElementById("expSector");
    var yearSelect = document.getElementById("expYear");
    var sec = sectorSelect ? sectorSelect.value : "ALL";
    var yr = yearSelect ? yearSelect.value : "ALL";
    var current = recordSelect.value;
    var filteredRecords = allRecords.filter(function(r) {
      return (sec === "ALL" || r.sektor === sec) && (yr === "ALL" || String(r.mula || "").indexOf(yr) === 0);
    }).sort(function(a, b) {
      return String(b.mula || "").localeCompare(String(a.mula || ""));
    });
    recordSelect.innerHTML = '<option value="">Pilih satu rekod aktiviti (' + filteredRecords.length + ')</option>' + filteredRecords.map(function(r) {
      var date = r.mula ? r.mula + " · " : "";
      return '<option value="' + esc(r.id) + '">' + esc(date + (r.tajuk || "Aktiviti tanpa tajuk")) + '</option>';
    }).join("");
    if (filteredRecords.some(function(r) { return String(r.id) === String(current); })) recordSelect.value = current;
  };

  window.loadAllData = function(showLoading) {
    if (isSupabaseMode) {
      Promise.all([backendApi.getSpadeActivities(), backendApi.getSpadeFeedback()])
        .then(function(results) {
          allRecords = results[0];
          allFeedback = results[1];
          showStatus(allRecords.length ? "" : "Sambungan Supabase berjaya. Belum ada rekod aktiviti.", allRecords.length ? "" : "info");
          populateSelects();
          renderCarousel();
          window.renderFeedGrid();
          window.renderAdminTable();
          window.renderAnalytics();
          window.renderBookshelf();
          window.renderFeedbackList();
        })
        .catch(function(err) {
          showStatus("Supabase belum dapat membaca data. Semak Data API, RLS dan sambungan Internet: " + (err && err.message ? err.message : err), "error");
        });
    } else if (isGasMode) {
      google.script.run
        .withSuccessHandler(function(records) {
          allRecords = Array.isArray(records) ? records : [];
          showStatus(allRecords.length ? "" : "Sambungan berjaya, tetapi tiada rekod ditemui.", allRecords.length ? "" : "info");
          populateSelects();
          renderCarousel();
          window.renderFeedGrid();
          window.renderAdminTable();
          window.renderAnalytics();
          window.renderBookshelf();
        })
        .withFailureHandler(function(err) {
          showStatus("Gagal membaca Google Sheets: " + (err && err.message ? err.message : err), "error");
        })
        .getRecords();

      google.script.run
        .withSuccessHandler(function(fbs) {
          allFeedback = Array.isArray(fbs) ? fbs : [];
          window.renderFeedbackList();
        })
        .getFeedback();
    } else {
      showStatus("Supabase backend tidak dapat dimuatkan. Semak sambungan Internet atau buka laman melalui HTTP/HTTPS.", "error");
      populateSelects();
    }
  };

  function renderCarousel() {
    var box = document.getElementById("heroCarousel");
    if (!box) return;
    if (!allRecords.length) {
      box.innerHTML = '<div style="height:100%;display:flex;align-items:center;justify-content:center;color:#cbd5e1;">Tiada rekod eBuletin buat masa ini.</div>';
      return;
    }
    var slides = allRecords.slice(0, 6);
    carouselIdx = 0;
    box.innerHTML = slides.map(function(rec, i) {
      var cover = parseImages(rec.pic)[0] || FALLBACK_IMG;
      return '<div class="carousel-slide ' + (i === 0 ? "active" : "") + '" onclick="window.openDetail(\'' + esc(rec.id) + '\')">' +
        '<img src="' + esc(cover) + '" onerror="this.src=\'' + FALLBACK_IMG + '\'">' +
        '<div class="carousel-grad"></div>' +
        '<div class="carousel-content">' +
          '<span class="carousel-badge">' + esc(rec.sektor) + '</span>' +
          '<div class="carousel-title">' + esc(rec.tajuk) + '</div>' +
          '<div class="carousel-desc">' + esc(rec.penerangan) + '</div>' +
          '<div class="carousel-meta"><span>📅 ' + esc(rec.mula || "-") + ' • 📍 ' + esc(rec.tempat || "-") + '</span><span>❤️ ' + (rec.likes || 0) + ' Suka</span></div>' +
        '</div></div>';
    }).join("") +
    '<button type="button" class="carousel-nav-btn carousel-prev" onclick="event.stopPropagation(); window.moveCarousel(-1)">‹</button>' +
    '<button type="button" class="carousel-nav-btn carousel-next" onclick="event.stopPropagation(); window.moveCarousel(1)">›</button>' +
    '<div class="carousel-dots">' + slides.map(function(_, i) {
      return '<button type="button" class="carousel-dot ' + (i === 0 ? "active" : "") + '" onclick="event.stopPropagation(); window.setCarousel(' + i + ')"></button>';
    }).join("") + '</div>';

    clearInterval(carouselTimer);
    carouselTimer = setInterval(function() { window.moveCarousel(1); }, 5000);
  }

  window.setCarousel = function(idx) {
    var slides = document.querySelectorAll(".carousel-slide");
    var dots = document.querySelectorAll(".carousel-dot");
    if (!slides.length) return;
    carouselIdx = (idx + slides.length) % slides.length;
    for (var i = 0; i < slides.length; i++) {
      slides[i].classList.toggle("active", i === carouselIdx);
      if (dots[i]) dots[i].classList.toggle("active", i === carouselIdx);
    }
  };
  window.moveCarousel = function(step) { window.setCarousel(carouselIdx + step); };

  window.renderFeedGrid = function() {
    var grid = document.getElementById("feedGrid");
    if (!grid) return;
    var q = (document.getElementById("feedSearch").value || "").toLowerCase();
    var sec = document.getElementById("feedSector").value;
    var yr = document.getElementById("feedYear").value;
    var filtered = allRecords.filter(function(r) {
      var mQ = !q || (r.tajuk + " " + r.penerangan + " " + r.tempat + " " + r.sektor).toLowerCase().indexOf(q) > -1;
      var mS = sec === "ALL" || r.sektor === sec;
      var mY = yr === "ALL" || (r.mula || "").indexOf(yr) === 0;
      return mQ && mS && mY;
    });
    document.getElementById("feedCountLabel").textContent = "Memaparkan " + filtered.length + " daripada " + allRecords.length + " rekod eBuletin";
    if (!filtered.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:32px;color:#64748b;">Tiada rekod sepadan ditemui.</div>';
      return;
    }
    grid.innerHTML = filtered.map(function(rec) {
      var thumb = parseImages(rec.pic)[0] || FALLBACK_IMG;
      return '<article class="feed-card" onclick="window.openDetail(\'' + esc(rec.id) + '\')">' +
        '<div class="feed-thumb"><img src="' + esc(thumb) + '" loading="lazy" onerror="this.src=\'' + FALLBACK_IMG + '\'"></div>' +
        '<div class="feed-body">' +
          '<div class="feed-top-row"><span class="sector-pill">' + esc(rec.sektor) + '</span><span class="date-lbl">' + esc(rec.mula || "-") + '</span></div>' +
          '<h3 class="feed-title">' + esc(rec.tajuk) + '</h3>' +
          '<p class="feed-desc">' + esc(rec.penerangan || "Tiada penerangan.") + '</p>' +
          '<div class="feed-footer"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:68%;">📍 ' + esc(rec.tempat || "-") + '</span>' +
          '<button type="button" class="like-pill" onclick="event.stopPropagation(); window.handleLike(\'' + esc(rec.id) + '\', this)">❤️ ' + (rec.likes || 0) + '</button></div>' +
        '</div></article>';
    }).join("");
  };

  window.openDetail = function(id) {
    var rec = allRecords.find(function(r) { return r.id === id; });
    if (!rec) return;
    var imgs = parseImages(rec.pic);
    document.getElementById("detailModalBody").innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px;">' +
        '<div><span class="sector-pill">' + esc(rec.sektor) + '</span><h3 style="font-size:20px;font-weight:800;margin-top:8px;">' + esc(rec.tajuk) + '</h3>' +
        '<div style="font-size:12.5px;color:#64748b;margin-top:4px;">📅 ' + esc(rec.mula) + ' • 📍 ' + esc(rec.tempat) + '</div></div>' +
        '<button type="button" class="btn btn-outline" onclick="window.closeModal(\'detailModal\')">✕</button>' +
      '</div>' +
      (imgs.length ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:14px 0;">' +
        imgs.map(function(u) { return '<img src="' + esc(u) + '" style="width:100%;height:210px;object-fit:cover;border-radius:12px;" onerror="this.src=\'' + FALLBACK_IMG + '\'">'; }).join("") + '</div>' : "") +
      '<div style="display:grid;gap:12px;margin-top:12px;">' +
        [['Sasaran', rec.sasaran], ['Objektif', rec.penerangan], ['Dapatan', rec.dapatan], ['Tindak Susul', rec.tindansusul]].filter(function(item) { return item[1]; }).map(function(item) { return '<section><strong>' + esc(item[0]) + '</strong><p style="font-size:14px;line-height:1.75;color:#334155;white-space:pre-line;margin:4px 0 0;">' + esc(item[1]) + '</p></section>'; }).join('') +
      '</div>' +
      ((rec.documents || []).length ? '<div style="margin-top:16px;border-top:1px solid #e2e8f0;padding-top:14px;"><strong>Lampiran dokumen</strong>' + rec.documents.map(function(file) {
        return '<p style="margin-top:8px;"><a href="' + esc(file.url) + '" target="_blank" rel="noopener noreferrer">📄 ' + esc(file.name || 'Buka PDF') + '</a></p>';
      }).join('') + '</div>' : '');
    document.getElementById("detailModal").classList.add("open");
  };

  window.closeModal = function(id) { document.getElementById(id).classList.remove("open"); };

  window.handleLike = function(id, btn) {
    var rec = allRecords.find(function(r) { return r.id === id; });
    if (rec) { rec.likes = (rec.likes || 0) + 1; if (btn) btn.textContent = "❤️ " + rec.likes; }
    if (isGasMode) google.script.run.toggleLikeRecord(id);
  };

  var MAX_IMAGE_DATA_URL_LENGTH = 165000;
  function compressImageFile(file) {
    return new Promise(function(resolve, reject) {
      if (!file.type || file.type.indexOf("image/") !== 0) { reject(new Error("Pilih fail gambar sahaja.")); return; }
      if (file.size > 20 * 1024 * 1024) { reject(new Error("Saiz gambar asal mestilah 20 MB atau kurang.")); return; }
      var reader = new FileReader();
      reader.onerror = function() { reject(new Error("Gambar tidak dapat dibaca.")); };
      reader.onload = function(event) {
        var img = new Image();
        img.onerror = function() { reject(new Error("Format gambar ini tidak disokong oleh pelayar.")); };
        img.onload = function() {
          var canvas = document.createElement("canvas");
          var maxDimension = 1200;
          var quality = 0.72;
          for (var attempt = 0; attempt < 8; attempt++) {
            var scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            var data = canvas.toDataURL("image/jpeg", quality);
            if (data.length <= MAX_IMAGE_DATA_URL_LENGTH) {
              resolve({ name: file.name, data: data });
              return;
            }
            if (quality > 0.5) quality -= 0.08;
            else { maxDimension = Math.max(480, Math.round(maxDimension * 0.8)); quality = 0.72; }
          }
          reject(new Error("Gambar terlalu besar selepas dikecilkan. Cuba pilih gambar lain."));
        };
        img.src = event.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  var MAX_IMAGES = 4;
  var editImages = [];        // gambar sedia ada yang dikekalkan semasa edit
  var editRemovedImages = []; // gambar sedia ada yang dibuang semasa edit
  var editPendingImages = []; // gambar baharu (data URL) untuk ditambah semasa edit

  function processImageFiles(files, inputId, currentCount, onAdded) {
    var input = document.getElementById(inputId);
    var selected = Array.prototype.slice.call(files || []);
    var slots = MAX_IMAGES - currentCount;
    if (!selected.length) return;
    if (imageProcessing) { input.value = ""; return; }
    if (selected.length > slots) showStatus("Maksimum " + MAX_IMAGES + " gambar boleh dilampirkan pada satu rekod.", "error");
    selected = selected.slice(0, Math.max(0, slots));
    if (!selected.length) { input.value = ""; return; }
    imageProcessing = true;
    input.disabled = true;
    Promise.all(selected.map(compressImageFile)).then(function(images) {
      onAdded(images);
      showStatus("Gambar sedia disimpan bersama rekod.", "info");
    }).catch(function(err) {
      showStatus(err.message || "Gambar tidak dapat diproses.", "error");
    }).finally(function() {
      imageProcessing = false;
      input.disabled = false;
      input.value = "";
    });
  }

  window.handleImageFiles = function(files) {
    processImageFiles(files, "fImages", pendingImages.length, function(images) {
      pendingImages = pendingImages.concat(images);
      window.renderImagePreviews();
    });
  };

  window.renderImagePreviews = function() {
    document.getElementById("imagePreviewStrip").innerHTML = pendingImages.map(function(img, i) {
      return '<div class="preview-item"><img src="' + img.data + '"><button type="button" class="preview-del" onclick="window.removePendingImg(' + i + ')">✕</button></div>';
    }).join("");
  };
  window.removePendingImg = function(i) { pendingImages.splice(i, 1); window.renderImagePreviews(); };

  function existingImagesOf(rec) {
    var media = Array.isArray(rec.media) ? rec.media.filter(function(m) { return m && m.url && (!m.kind || m.kind === "image"); }) : [];
    if (media.length) return media.map(function(m) { return Object.assign({ kind: "image" }, m); });
    // Rekod lama: hanya ada senarai URL dalam lajur pic.
    return String(rec.pic || "").split(/\n|,(?=\s*https?:\/\/)/).map(function(s) { return s.trim(); }).filter(Boolean)
      .map(function(url) { return { kind: "image", url: url, key: null, name: "" }; });
  }

  window.handleEditImageFiles = function(files) {
    processImageFiles(files, "eImages", editImages.length + editPendingImages.length, function(images) {
      editPendingImages = editPendingImages.concat(images);
      window.renderEditImages();
    });
  };

  window.renderEditImages = function() {
    var strip = document.getElementById("editImageStrip");
    if (!strip) return;
    var kept = editImages.map(function(img, i) {
      var src = parseImages(img.url)[0] || img.url;
      return '<div class="preview-item"><img src="' + esc(src) + '" alt="" onerror="this.src=\'' + FALLBACK_IMG + '\'"><button type="button" class="preview-del" title="Padam gambar" onclick="window.removeEditImage(' + i + ')">✕</button></div>';
    });
    var fresh = editPendingImages.map(function(img, i) {
      return '<div class="preview-item"><img src="' + img.data + '" alt=""><span class="preview-badge">BARU</span><button type="button" class="preview-del" title="Buang gambar" onclick="window.removeEditPendingImage(' + i + ')">✕</button></div>';
    });
    var total = editImages.length + editPendingImages.length;
    strip.innerHTML = kept.concat(fresh).join("") || '<p style="color:#64748b;font-size:13px;">Tiada gambar dilampirkan.</p>';
    var zone = document.getElementById("editDropZone");
    if (zone) zone.style.display = total >= MAX_IMAGES ? "none" : "";
    var count = document.getElementById("editImageCount");
    if (count) count.textContent = total + " / " + MAX_IMAGES + " gambar";
  };

  window.removeEditImage = function(i) {
    var removed = editImages.splice(i, 1)[0];
    if (removed) editRemovedImages.push(removed);
    window.renderEditImages();
  };
  window.removeEditPendingImage = function(i) { editPendingImages.splice(i, 1); window.renderEditImages(); };

  function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(',');
    var mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
    var raw = atob(parts[1]);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new File([bytes], 'gambar-' + Date.now() + '.jpg', { type: mime });
  }

  async function uploadPendingMedia(activityId, uploaded) {
    for (var i = 0; i < pendingImages.length; i++) {
      uploaded.push(await backendApi.uploadSpadeMedia(activityId, dataUrlToBlob(pendingImages[i].data), 'image', i + 1));
    }
    return uploaded;
  }

  window.handleAddRecord = function(e) {
    e.preventDefault();
    if (imageProcessing) { showStatus("Tunggu sehingga gambar selesai dikecilkan.", "error"); return; }
    if (isSupabaseMode) {
      var backendBtn = document.getElementById("btnSubmitRecord");
      backendBtn.disabled = true; backendBtn.textContent = pendingImages.length ? "Menyimpan rekod dan lampiran..." : "Menyimpan rekod...";
      var activityId = null;
      var uploadedAssets = [];
      backendApi.addSpadeActivity({
        tajuk: document.getElementById("fTajuk").value.trim(),
        sektor: document.getElementById("fSektor").value,
        tempat: document.getElementById("fTempat").value.trim(),
        mula: document.getElementById("fMula").value,
        tamat: document.getElementById("fTamat").value || document.getElementById("fMula").value,
        sasaran: document.getElementById("fSasaran").value.trim(),
        penerangan: document.getElementById("fPenerangan").value.trim(),
        dapatan: document.getElementById("fDapatan").value.trim(),
        tindansusul: document.getElementById("fTindansusul").value.trim()
      }).then(async function(id) {
        activityId = id;
        await uploadPendingMedia(id, uploadedAssets);
        await backendApi.updateSpadeActivityMedia(id, uploadedAssets);
      }).then(function() {
        backendBtn.disabled = false; backendBtn.textContent = "Hantar & Simpan Rekod";
        document.getElementById("addRecordForm").reset();
        pendingImages = []; window.renderImagePreviews();
        showStatus("Rekod dan lampiran berjaya disimpan ke Supabase.", "info");
        window.loadAllData(true);
        window.switchTab("feed", document.querySelectorAll(".nav-btn")[0]);
      }).catch(async function(err) {
        if (activityId) {
          try {
            await backendApi.deleteSpadeActivity(activityId);
          } catch (cleanupError) { console.error('Pembersihan rekod gagal:', cleanupError); }
        }
        showStatus("Rekod/lampiran gagal disimpan: " + (err && err.message ? err.message : err), "error");
      }).finally(function() { backendBtn.disabled = false; backendBtn.textContent = "Hantar & Simpan Rekod"; });
      return;
    }
    var btn = document.getElementById("btnSubmitRecord");
    btn.disabled = true; btn.textContent = "Menyimpan...";
    var payload = {
      tajuk: document.getElementById("fTajuk").value.trim(),
      sektor: document.getElementById("fSektor").value,
      tempat: document.getElementById("fTempat").value.trim(),
      mula: document.getElementById("fMula").value,
      tamat: document.getElementById("fTamat").value || document.getElementById("fMula").value,
      sasaran: document.getElementById("fSasaran").value.trim(),
      penerangan: document.getElementById("fPenerangan").value.trim(),
      dapatan: document.getElementById("fDapatan").value.trim(),
      tindansusul: document.getElementById("fTindansusul").value.trim(),
      images: pendingImages
    };
    google.script.run
      .withSuccessHandler(function() {
        btn.disabled = false; btn.textContent = "💾 Hantar & Simpan Rekod";
        document.getElementById("addRecordForm").reset();
        pendingImages = []; window.renderImagePreviews();
        window.loadAllData(true);
        window.switchTab("feed", document.querySelectorAll(".nav-btn")[0]);
      })
      .withFailureHandler(function(err) {
        btn.disabled = false; btn.textContent = "💾 Hantar & Simpan Rekod";
        showStatus("Ralat simpan: " + err.message, "error");
      })
      .addRecord(payload);
  };

  window.renderAdminTable = function() {
    var tbody = document.getElementById("adminTableBody");
    if (!tbody) return;
    var q = (document.getElementById("adminSearch").value || "").toLowerCase();
    var sec = document.getElementById("adminSector").value;
    var rows = allRecords.filter(function(r) {
      return (!q || (r.tajuk + " " + r.tempat + " " + r.sektor).toLowerCase().indexOf(q) > -1) && (sec === "ALL" || r.sektor === sec);
    });
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b;padding:24px;">Tiada rekod ditemui.</td></tr>'; return; }
    tbody.innerHTML = rows.map(function(r) {
      if (isSupabaseMode && !authUser) return '<tr><td>' + esc(r.mula || "-") + '</td><td style="font-weight:700;">' + esc(r.tajuk) + '</td><td><span class="sector-pill">' + esc(r.sektor) + '</span></td><td>' + esc(r.tempat || "-") + '</td><td style="text-align:right;color:#64748b;font-size:12px;">Log masuk untuk edit</td></tr>';
      var deleteAction = isSupabaseMode && !isStaffUser ? '' : ' <button type="button" class="btn btn-danger" style="padding:6px 10px;font-size:12px;" onclick="window.confirmDelete(\'' + esc(r.id) + '\')">🗑️</button>';
      return '<tr><td>' + esc(r.mula || "-") + '</td><td style="font-weight:700;">' + esc(r.tajuk) + '</td><td><span class="sector-pill">' + esc(r.sektor) + '</span></td><td>' + esc(r.tempat || "-") + '</td>' +
        '<td style="text-align:right;white-space:nowrap;"><button type="button" class="btn btn-outline" style="padding:6px 10px;font-size:12px;" onclick="window.openEdit(\'' + esc(r.id) + '\')">✏️ Edit</button>' + deleteAction + '</td></tr>';
    }).join("");
  };

  window.openEdit = function(id) {
    if (isSupabaseMode && !authUser) { showStatus("Log masuk diperlukan untuk mengedit rekod.", "error"); return; }
    var r = allRecords.find(function(x) { return x.id === id; });
    if (!r) return;
    document.getElementById("eId").value = r.id;
    document.getElementById("eTajuk").value = r.tajuk;
    document.getElementById("eSektor").value = r.sektor;
    document.getElementById("eTempat").value = r.tempat;
    document.getElementById("eMula").value = r.mula;
    document.getElementById("eTamat").value = r.tamat || r.mula;
    document.getElementById("eSasaran").value = r.sasaran || "";
    document.getElementById("ePenerangan").value = r.penerangan || "";
    document.getElementById("eDapatan").value = r.dapatan || "";
    document.getElementById("eTindansusul").value = r.tindansusul || "";
    editImages = existingImagesOf(r);
    editRemovedImages = [];
    editPendingImages = [];
    var imageField = document.getElementById("editImageField");
    if (imageField) imageField.style.display = isSupabaseMode ? "" : "none";
    window.renderEditImages();
    document.getElementById("editModal").classList.add("open");
  };

  window.handleUpdateRecord = function(e) {
    e.preventDefault();
    if (isSupabaseMode) {
      if (!authUser) { showStatus("Log masuk diperlukan untuk mengemas kini rekod.", "error"); return; }
      if (imageProcessing) { showStatus("Tunggu sehingga gambar selesai dikecilkan.", "error"); return; }
      var backendEditBtn = document.getElementById("btnSaveEdit");
      var editId = document.getElementById("eId").value;
      var imagesChanged = editRemovedImages.length > 0 || editPendingImages.length > 0;
      var newlyUploaded = [];
      backendEditBtn.disabled = true;
      backendEditBtn.textContent = imagesChanged ? "Menyimpan perubahan dan gambar..." : "Menyimpan...";
      backendApi.updateSpadeActivity(editId, {
        tajuk: document.getElementById("eTajuk").value.trim(),
        sektor: document.getElementById("eSektor").value,
        tempat: document.getElementById("eTempat").value.trim(),
        mula: document.getElementById("eMula").value,
        tamat: document.getElementById("eTamat").value || document.getElementById("eMula").value,
        sasaran: document.getElementById("eSasaran").value.trim(),
        penerangan: document.getElementById("ePenerangan").value.trim(),
        dapatan: document.getElementById("eDapatan").value.trim(),
        tindansusul: document.getElementById("eTindansusul").value.trim()
      }).then(async function() {
        if (!imagesChanged) return;
        var stamp = Date.now();
        for (var i = 0; i < editPendingImages.length; i++) {
          newlyUploaded.push(await backendApi.uploadSpadeMedia(editId, dataUrlToBlob(editPendingImages[i].data), 'image', stamp + i));
        }
        await backendApi.setSpadeActivityImages(editId, editImages.concat(newlyUploaded));
        newlyUploaded = []; // sudah disimpan pada rekod; jangan dipadam jika langkah seterusnya gagal
        var oldKeys = editRemovedImages.map(function(img) { return img.key; }).filter(Boolean);
        try { await backendApi.removeSpadeMediaFiles(oldKeys); }
        catch (cleanupError) { console.warn('Fail gambar lama tidak dapat dipadam dari storan:', cleanupError); }
      }).then(function() {
        editPendingImages = []; editRemovedImages = [];
        window.closeModal("editModal"); showStatus("Rekod berjaya dikemas kini.", "info"); window.loadAllData(true);
      }).catch(async function(err) {
        var keys = newlyUploaded.map(function(img) { return img.key; }).filter(Boolean);
        if (keys.length) { try { await backendApi.removeSpadeMediaFiles(keys); } catch (cleanupError) { console.warn(cleanupError); } }
        showStatus("Gagal kemas kini: " + (err && err.message ? err.message : err), "error");
      }).finally(function() { backendEditBtn.disabled = false; backendEditBtn.textContent = "Simpan Perubahan"; });
      return;
    }
    var btn = document.getElementById("btnSaveEdit");
    btn.disabled = true;
    google.script.run
      .withSuccessHandler(function() { btn.disabled = false; window.closeModal("editModal"); window.loadAllData(true); })
      .withFailureHandler(function(err) { btn.disabled = false; alert("Gagal kemas kini: " + err.message); })
      .updateRecord({
        id: document.getElementById("eId").value,
        tajuk: document.getElementById("eTajuk").value.trim(),
        sektor: document.getElementById("eSektor").value,
        tempat: document.getElementById("eTempat").value.trim(),
        mula: document.getElementById("eMula").value,
        tamat: document.getElementById("eTamat").value,
        sasaran: document.getElementById("eSasaran").value.trim(),
        penerangan: document.getElementById("ePenerangan").value.trim(),
        dapatan: document.getElementById("eDapatan").value.trim(),
        tindansusul: document.getElementById("eTindansusul").value.trim()
      });
  };

  window.confirmDelete = function(id) {
    if (isSupabaseMode && !isStaffUser) { showStatus("Log masuk staf diperlukan untuk memadam rekod.", "error"); return; }
    if (!confirm("Anda pasti mahu memadam rekod ini?")) return;
    if (isSupabaseMode) {
      backendApi.deleteSpadeActivity(id).then(function() { showStatus("Rekod telah dipadam.", "info"); window.loadAllData(true); })
        .catch(function(err) { showStatus("Gagal memadam rekod: " + (err && err.message ? err.message : err), "error"); });
      return;
    }
    google.script.run.withSuccessHandler(function() { window.loadAllData(true); }).deleteRecord(id);
  };

  window.renderAnalytics = function() {
    if (!document.getElementById("kpiGrid")) return;
    var total = allRecords.length;
    var secSet = {};
    var totalLikes = 0, withPhotos = 0;
    allRecords.forEach(function(r) {
      if (r.sektor) secSet[r.sektor] = (secSet[r.sektor] || 0) + 1;
      totalLikes += (r.likes || 0);
      if (parseImages(r.pic).length > 0) withPhotos++;
    });
    var entries = Object.keys(secSet).map(function(k) { return [k, secSet[k]]; }).sort(function(a, b) { return b[1] - a[1]; });
    document.getElementById("kpiGrid").innerHTML =
      '<div class="kpi-card"><div class="kpi-val">' + total + '</div><div class="kpi-lbl">Jumlah Rekod</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + entries.length + '</div><div class="kpi-lbl">Sektor Aktif</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + withPhotos + '</div><div class="kpi-lbl">Rekod Bergambar</div></div>' +
      '<div class="kpi-card"><div class="kpi-val">' + totalLikes + '</div><div class="kpi-lbl">Jumlah Suka</div></div>';
    var maxVal = entries.length ? entries[0][1] : 1;
    document.getElementById("sectorBars").innerHTML = entries.map(function(e) {
      return '<div class="bar-row"><div class="bar-head"><span>' + esc(e[0]) + '</span><span>' + e[1] + ' rekod</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + Math.round((e[1] / maxVal) * 100) + '%"></div></div></div>';
    }).join("") || '<p style="color:#64748b;">Tiada data.</p>';
  };

  window.handleAddFeedback = function(e) {
    e.preventDefault();
    if (isSupabaseMode) {
      backendApi.addSpadeFeedback({
        nama: document.getElementById("fbNama").value.trim(),
        penarafan: document.getElementById("fbRate").value,
        ulasan: document.getElementById("fbUlasan").value.trim()
      }).then(function() {
        document.getElementById("fbNama").value = "";
        document.getElementById("fbUlasan").value = "";
        showStatus("Terima kasih. Maklum balas berjaya disimpan.", "info");
        backendApi.getSpadeFeedback().then(function(fbs) { allFeedback = fbs; window.renderFeedbackList(); });
      }).catch(function(err) {
        showStatus("Maklum balas gagal disimpan: " + (err && err.message ? err.message : err), "error");
      });
      return;
    }
    google.script.run.withSuccessHandler(function() {
      document.getElementById("fbNama").value = ""; document.getElementById("fbUlasan").value = "";
      window.loadAllData(false);
    }).addFeedback({
      nama: document.getElementById("fbNama").value.trim(),
      penarafan: document.getElementById("fbRate").value,
      ulasan: document.getElementById("fbUlasan").value.trim()
    });
  };

  window.renderFeedbackList = function() {
    var el = document.getElementById("feedbackList");
    if (!el) return;
    el.innerHTML = allFeedback.length ? allFeedback.map(function(f) {
      return '<div style="padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">' +
        '<div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;"><span>' + esc(f.nama) + '</span><span>' + esc(f.tarikh) + '</span></div>' +
        '<p style="font-size:13px;color:#334155;margin-top:5px;">' + esc(f.ulasan) + '</p></div>';
    }).join("") : '<div style="font-size:13px;color:#64748b;">Belum ada maklum balas.</div>';
  };

  // === PENJANA ONE PAGE REPORT (OPR) SATU REKOD ===
  window.openSingleOPR = function() {
    var select = document.getElementById("expRecord");
    if (!select || !select.value) {
      alert("Pilih satu rekod aktiviti dahulu untuk menjana OPR.");
      return;
    }
    window.openSectorOPR(select.value);
  };

  window.openSectorOPR = function(recordId) {
    if (recordId == null || recordId === "") {
      alert("Pilih satu rekod aktiviti dahulu untuk menjana OPR.");
      return;
    }
    var rows = allRecords.filter(function(r) { return String(r.id) === String(recordId); });

    if (!rows.length) {
      alert("Tiada rekod ditemui untuk menjana One Page Report bagi pilihan ini.");
      return;
    }

    document.getElementById("magTitleBar").textContent = "One Page Report (OPR) — 1 Rekod";

    var BULAN = ["Januari", "Februari", "Mac", "April", "Mei", "Jun", "Julai", "Ogos", "September", "Oktober", "November", "Disember"];
    function fmtTarikh(s) {
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
      return m ? parseInt(m[3], 10) + " " + BULAN[parseInt(m[2], 10) - 1] + " " + m[1] : (s || "-");
    }
    var now = new Date();
    var pad2 = function(n) { return ("0" + n).slice(-2); };
    var ICON = {
      penganjur: '<path d="M4 21V6l8-3 8 3v15"/><path d="M9 21v-5h6v5"/><path d="M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01"/>',
      tarikh: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
      tempat: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
      sasaran: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
      objektif: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
      dapatan: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V7M17 16V9"/>',
      tindak: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
      kamera: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>'
    };
    var svg = function(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg>'; };

    var html = rows.map(function(r, idx) {
      var imgs = parseImages(r.pic).slice(0, 4);
      var tarikhStr = fmtTarikh(r.mula);
      if (r.tamat && r.tamat !== r.mula) tarikhStr += " – " + fmtTarikh(r.tamat);
      var refNo = "OPR/" + ((r.mula || "").slice(0, 4) || now.getFullYear()) + "/" + String(r.id).slice(-4).toUpperCase();
      var gClass = imgs.length <= 1 ? "g1" : (imgs.length === 2 ? "g2" : (imgs.length === 3 ? "g3" : "g4"));

      var galleryHTML = imgs.length
        ? '<div class="opr-gallery-grid ' + gClass + '">' + imgs.map(function(u, k) {
            return '<div class="opr-photo-card"><img src="' + esc(u) + '" alt="" onerror="this.src=\'' + FALLBACK_IMG + '\'"><span class="opr-photo-tag">GAMBAR ' + pad2(k + 1) + '</span></div>';
          }).join("") + '</div>'
        : '<div class="opr-no-photo"><div class="opr-row-ico">' + svg("kamera") + '</div>Tiada lampiran gambar direkodkan untuk program ini.</div>';

      var fields = [['Sasaran', r.sasaran, 'sasaran'], ['Objektif', r.penerangan, 'objektif'], ['Dapatan', r.dapatan, 'dapatan'], ['Tindak Susul', r.tindansusul, 'tindak']]
        .filter(function(item) { return item[1]; });
      var textLen = fields.reduce(function(n, item) { return n + String(item[1]).length; }, 0);
      var density = textLen > 1500 ? " opr-dense opr-xdense" : (textLen > 900 ? " opr-dense" : "");
      var summaryRows = fields.map(function(item) {
        return '<div class="opr-row"><div class="opr-row-ico">' + svg(item[2]) + '</div><div><div class="opr-row-k">' + esc(item[0]) + '</div><div class="opr-row-v">' + esc(item[1]) + '</div></div></div>';
      }).join("");
      var heroImg = imgs.length ? '<img class="opr-hero-img" src="' + esc(imgs[0]) + '" alt="" onerror="this.remove()">' : '';
      var tile = function(k, label, value) {
        return '<div class="opr-hero-tile"><div class="opr-ico">' + svg(k) + '</div><div><div class="opr-meta-k">' + label + '</div><div class="opr-meta-v">' + esc(value || "-") + '</div></div></div>';
      };

      return '<section class="a4-page opr-page' + density + '">' +
        '<div class="opr-topbar"></div>' +
        '<div class="opr-body">' +
          '<header class="opr-header">' +
            '<div class="opr-org"><img class="opr-logo" src="assets/logo-ppdl.png" alt="Kementerian Pendidikan — Pejabat Pendidikan Daerah Limbang"></div>' +
            '<div class="opr-doc">' +
              '<div class="opr-doc-kicker">Laporan Satu Halaman</div>' +
              '<div class="opr-doc-type">ONE PAGE REPORT</div>' +
              '<div class="opr-doc-meta"><span>No. Rujukan<b>' + esc(refNo) + '</b></span></div>' +
            '</div>' +
          '</header>' +
          '<div class="opr-hero">' + heroImg + '<div class="opr-hero-deco"></div>' +
            '<div class="opr-hero-inner">' +
              '<span class="opr-chip">' + esc(r.sektor || "Sektor / Unit") + '</span>' +
              '<h1 class="opr-prog-title">' + esc(r.tajuk) + '</h1>' +
              '<div class="opr-hero-meta">' +
                tile("penganjur", "Penganjur", r.sektor) +
                tile("tarikh", "Tarikh Pelaksanaan", tarikhStr) +
                tile("tempat", "Tempat / Platform", r.tempat) +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="opr-sec-head"><span class="opr-sec-num">01</span>Ringkasan Pelaksanaan</div>' +
          '<div class="opr-summary">' + (summaryRows || '<div class="opr-empty-note">Tiada ringkasan pelaksanaan direkodkan.</div>') + '</div>' +
          '<div class="opr-gallery-wrap">' +
            '<div class="opr-sec-head"><span class="opr-sec-num">02</span>Dokumentasi Bergambar</div>' +
            galleryHTML +
          '</div>' +
          '<div class="opr-sign-row">' +
            '<div><div class="opr-sign-lbl">Disediakan oleh</div><div class="opr-sign-line"></div><div class="opr-sign-role">Penyelaras Program, ' + esc(r.sektor || "-") + '</div><div class="opr-sign-date">Tarikh:</div></div>' +
            '<div><div class="opr-sign-lbl">Disahkan oleh</div><div class="opr-sign-line"></div><div class="opr-sign-role">Pegawai Pendidikan Daerah / Ketua Sektor</div><div class="opr-sign-date">Tarikh:</div></div>' +
            '<div class="opr-stamp">COP<br>RASMI</div>' +
          '</div>' +
        '</div>' +
        '<footer class="opr-footer"><span><b>SPaDe</b> • SISTEM PENGUMPULAN DATA eBULETIN • PPD LIMBANG</span><span class="opr-page-no">' + pad2(idx + 1) + ' / ' + pad2(rows.length) + '</span></footer>' +
      '</section>';
    }).join("");

    document.getElementById("magViewport").innerHTML = html;
    document.getElementById("magazineOverlay").classList.add("open");
  };

  // === BULETIN BOOK SUKU TAHUNAN ===
  function getQuarterRecords(qObj, year) {
    return allRecords.filter(function(r) {
      if (!r.mula) return false;
      var p = r.mula.split("-");
      return p.length >= 2 && p[0] === String(year) && qObj.monthNums.indexOf(parseInt(p[1], 10)) > -1;
    }).sort(function(a, b) {
      var sa = SECTOR_ORDER.indexOf(a.sektor); if (sa === -1) sa = 99;
      var sb = SECTOR_ORDER.indexOf(b.sektor); if (sb === -1) sb = 99;
      return sa !== sb ? (sa - sb) : String(b.mula).localeCompare(String(a.mula));
    });
  }

  window.renderBookshelf = function() {
    var yearSelect = document.getElementById("bookYearSelect");
    var bookshelf = document.getElementById("bookshelfGrid");
    if (!yearSelect || !bookshelf) return;
    var year = yearSelect.value || String(new Date().getFullYear());
    bookshelf.innerHTML = QUARTERS.map(function(q) {
      var recs = getQuarterRecords(q, year);
      var lead = recs.find(function(r) { return parseImages(r.pic).length; }) || recs[0];
      var image = lead ? (parseImages(lead.pic)[0] || FALLBACK_IMG) : FALLBACK_IMG;
      var leadTitle = lead ? lead.tajuk : "Sorotan program pendidikan";
      var openHandler = recs.length ? ' onclick="window.selectQuarterlyBook(this,\'' + q.key + '\',\'' + year + '\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();window.selectQuarterlyBook(this,\'' + q.key + '\',\'' + year + '\')}" tabindex="0" role="button"' : ' aria-disabled="true"';
      return '<article class="book-card"' + openHandler + ' aria-label="' + q.vol + ' ' + year + ', ' + recs.length + ' sorotan program">' +
        '<div class="book-cover" style="--book-accent:' + q.primary + '"><div class="book-cover-art"><img src="' + esc(image) + '" alt="" onerror="this.src=\'' + FALLBACK_IMG + '\'"></div><div class="book-cover-shade"></div>' +
        '<div class="book-cover-content"><div class="book-cover-top"><span>PPD LIMBANG<br>ARKIB DIGITAL</span><span class="book-ed-tag">' + q.vol + '<br>' + year + '</span></div>' +
        '<div class="book-cover-middle"><div class="book-overline">SOROTAN SUKU TAHUNAN</div><div class="book-title">eBuletin<br><span>' + q.months + '</span></div><div class="book-lead-title">' + esc(leadTitle) + '</div></div>' +
        '<div class="book-cover-footer"><span class="book-record-count">' + recs.length + '<small>PROGRAM</small></span><span class="book-open-label">' + (recs.length ? 'BUKA EDISI <b>↗</b>' : 'EDISI BELUM DIISI') + '</span></div></div></div></article>';
    }).join("");
  };

  window.selectQuarterlyBook = function(card, qKey, year) {
    if (!card || card.getAttribute("aria-disabled") === "true" || card.classList.contains("is-opening")) return;
    card.classList.add("is-opening");
    window.setTimeout(function() {
      card.classList.remove("is-opening");
      window.openQuarterlyBuletinBook(qKey, year);
    }, 540);
  };

  window.openQuarterlyBuletinBook = function(qKey, year) {
    var qObj = QUARTERS.find(function(q) { return q.key === qKey; }) || QUARTERS[0];
    var recs = getQuarterRecords(qObj, year);
    if (!recs.length) return;
    activeMagContext = { qObj: qObj, year: year, recs: recs };
    document.getElementById("magTitleBar").textContent = "📖 eBuletin " + qObj.vol + " (" + qObj.months + " " + year + ") • " + recs.length + " Sorotan";
    document.getElementById("magazineOverlay").classList.add("open");
    window.rerenderMagazine();
  };

  window.closeMagazine = function() { document.getElementById("magazineOverlay").classList.remove("open"); };
  window.rerenderMagazine = function() {
    if (!activeMagContext) return;
    var qObj = activeMagContext.qObj, year = activeMagContext.year, recs = activeMagContext.recs;
    var cssVars = "--ed-primary:" + qObj.primary + ";--ed-dark:" + qObj.dark + ";--ed-soft:" + qObj.soft + ";";
    var issueNo = String(qObj.vol || "").replace(/\D/g, "").slice(-2) || "01";
    var BULAN = ["Januari", "Februari", "Mac", "April", "Mei", "Jun", "Julai", "Ogos", "September", "Oktober", "November", "Disember"];
    var pad2 = function(n) { return ("0" + n).slice(-2); };
    var fmtTarikh = function(s) {
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
      return m ? parseInt(m[3], 10) + " " + BULAN[parseInt(m[2], 10) - 1] + " " + m[1] : (s || "");
    };
    var tarikhRec = function(r) {
      var t = fmtTarikh(r.mula) || "Tarikh tidak dinyatakan";
      if (r.tamat && r.tamat !== r.mula) t += " – " + fmtTarikh(r.tamat);
      return t;
    };
    var period = qObj.months.replace(/\s*—\s*/, " – ");
    var ICON = {
      tarikh: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
      tempat: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
      kamera: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>'
    };
    var icon = function(k) { return '<i><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg></i>'; };
    var imgTag = function(u, eager) { return '<img src="' + esc(u) + '" alt=""' + (eager ? '' : ' loading="lazy"') + ' onerror="this.src=\'' + FALLBACK_IMG + '\'">'; };
    var footer = function(left, pageNo) { return '<footer class="bk-footer"><span>' + left + '</span><span class="bk-page-no">' + pad2(pageNo) + '</span></footer>'; };
    var running = '<div class="bk-running"><span class="bk-brand"><b>eBuletin PPD Limbang</b></span><span>' + qObj.vol + ' · ' + period + ' ' + year + '</span></div>';

    // Sektor dan penomboran halaman: kulit (1), isi kandungan (2..), kemudian satu cerita bagi setiap halaman.
    var sectorCounts = {};
    recs.forEach(function(r) { var s = r.sektor || "Lain-lain"; sectorCounts[s] = (sectorCounts[s] || 0) + 1; });
    var sectors = Object.keys(sectorCounts);
    var FIRST_TOC = 26, NEXT_TOC = 32;
    var tocPages = recs.length <= FIRST_TOC ? 1 : 1 + Math.ceil((recs.length - FIRST_TOC) / NEXT_TOC);
    var firstStoryPage = 2 + tocPages;

    // --- Kulit ---
    var coverImgs = [];
    recs.forEach(function(r) { var im = parseImages(r.pic); if (im.length && coverImgs.length < 3) coverImgs.push(im[0]); });
    var mosaic = coverImgs.length
      ? '<div class="bk-mosaic n' + coverImgs.length + '">' + coverImgs.map(function(u) { return '<div class="bk-m">' + imgTag(u, true) + '</div>'; }).join("") + '</div>'
      : '<div class="bk-mosaic empty"></div>';
    var html = '<section class="a4-page bk-page bk-cover" style="' + cssVars + '">' +
      '<div class="bk-topbar"></div>' +
      '<div class="bk-cover-head"><img src="assets/logo-ppdl.png" alt="Kementerian Pendidikan — Pejabat Pendidikan Daerah Limbang">' +
        '<div class="bk-cover-issue"><span>EDISI</span><strong>' + issueNo + '</strong><small>' + year + '</small></div></div>' +
      mosaic +
      '<div class="bk-cover-panel">' +
        '<div class="bk-cover-overline">SOROTAN SUKU TAHUNAN</div>' +
        '<h1 class="bk-cover-title">eBuletin<span>Pejabat Pendidikan Daerah Limbang</span></h1>' +
        '<div><span class="bk-cover-period">' + period + ' ' + year + '</span></div>' +
        '<div class="bk-cover-picks"><div class="bk-cover-picks-lbl">SOROTAN DALAM EDISI INI</div>' + recs.slice(0, 3).map(function(r, i) { return '<div class="bk-cover-pick"><b>' + pad2(i + 1) + '</b><span>' + esc(r.tajuk) + '</span></div>'; }).join("") + '</div>' +
        '<div class="bk-cover-stats">' +
          '<div><strong>' + recs.length + '</strong><span>PROGRAM DIDOKUMENTASI</span></div>' +
          '<div><strong>' + sectors.length + '</strong><span>SEKTOR / UNIT</span></div>' +
          '<div><strong>' + issueNo + '</strong><span>EDISI ' + year + '</span></div>' +
        '</div>' +
      '</div>' +
      footer('<b>SPaDe</b> · SISTEM PENGUMPULAN DATA eBULETIN', 1) +
      '</section>';

    // --- Isi kandungan ---
    function tocItem(r, i) {
      return '<div class="bk-toc-item"><span class="bk-toc-no">' + pad2(i + 1) + '</span>' +
        '<div class="bk-toc-copy"><strong>' + esc(r.tajuk) + '</strong><span>' + esc(r.sektor || "Lain-lain") + ' · ' + esc(fmtTarikh(r.mula)) + '</span></div>' +
        '<span class="bk-toc-pg">' + pad2(firstStoryPage + i) + '</span></div>';
    }
    for (var t = 0; t < tocPages; t++) {
      var start = t === 0 ? 0 : FIRST_TOC + (t - 1) * NEXT_TOC;
      var chunk = recs.slice(start, start + (t === 0 ? FIRST_TOC : NEXT_TOC));
      var rowsPerCol = Math.max(1, Math.ceil(chunk.length / 2));
      html += '<section class="a4-page bk-page bk-toc-page" style="' + cssVars + '"><div class="bk-topbar"></div><div class="bk-body">' + running +
        (t === 0
          ? '<div class="bk-toc-intro"><div><div class="bk-eyebrow">Dalam edisi ini</div><h2 class="bk-toc-title">Isi Kandungan</h2><div class="bk-toc-lead">Sorotan program dan aktiviti warga pendidikan daerah Limbang, ' + period + ' ' + year + '.</div></div>' +
            '<div class="bk-toc-stat"><div><strong>' + recs.length + '</strong><span>PROGRAM</span></div><div><strong>' + sectors.length + '</strong><span>SEKTOR / UNIT</span></div></div></div>' +
            '<div class="bk-sectors"><div class="bk-sectors-lbl">INDEKS SEKTOR</div>' + sectors.map(function(s) { return '<span class="bk-sector">' + esc(s) + '<b>' + sectorCounts[s] + '</b></span>'; }).join("") + '</div>'
          : '<div class="bk-toc-intro"><div><div class="bk-eyebrow">Sambungan</div><h2 class="bk-toc-title">Isi Kandungan</h2></div></div>') +
        '<div class="bk-toc" style="--rows:' + rowsPerCol + '">' + chunk.map(function(r, i) { return tocItem(r, start + i); }).join("") + '</div>' +
        '</div>' + footer('ISI KANDUNGAN · ' + qObj.vol + ' ' + year, 2 + t) + '</section>';
    }

    // --- Halaman cerita ---
    recs.forEach(function(rec, idx) {
      var images = parseImages(rec.pic);
      var text = (rec.penerangan || "").trim() || "Maklumat program belum disertakan.";
      var len = text.length;
      var density = len > 2200 ? " d3" : (len > 1500 ? " d2" : (len > 850 ? " d1" : ""));
      var hero = images.length
        ? '<div class="bk-hero">' + imgTag(images[0], idx < 2) + '<span class="bk-hero-no">CERITA <b>' + pad2(idx + 1) + '</b> / ' + pad2(recs.length) + '</span>' +
            '<span class="bk-hero-count">' + icon("kamera") + images.length + ' FOTO</span></div>'
        : '<div class="bk-hero empty"><strong>' + pad2(idx + 1) + '</strong><span>CATATAN PROGRAM<br>' + esc(rec.sektor || "") + '</span></div>';
      var rest = images.slice(1);
      var shown = rest.slice(0, 4);
      var strip = shown.length
        ? '<div class="bk-strip" style="--n:' + shown.length + '">' + shown.map(function(u, k) {
            var more = (k === shown.length - 1 && rest.length > shown.length) ? ' class="more" data-more="+' + (rest.length - shown.length + 1) + '"' : '';
            return '<div' + more + '>' + imgTag(u) + '</div>';
          }).join("") + '</div>'
        : '';
      html += '<section class="a4-page bk-page bk-story' + density + '" style="' + cssVars + '"><div class="bk-topbar"></div><div class="bk-body">' + running +
        hero +
        '<div class="bk-story-head"><span class="bk-chip">' + esc(rec.sektor || "Lain-lain") + '</span>' +
          '<h2 class="bk-story-title' + ((rec.tajuk || "").length > 110 ? ' long' : '') + '">' + esc(rec.tajuk) + '</h2></div>' +
        '<div class="bk-meta"><span>' + icon("tarikh") + esc(tarikhRec(rec)) + '</span><span>' + icon("tempat") + esc(rec.tempat || "Tempat tidak dinyatakan") + '</span></div>' +
        '<div class="bk-text-wrap"><div class="bk-text' + (len < 380 ? ' one-col' : '') + (len >= 250 && /^[A-Za-zÀ-ÿ]/.test(text) ? ' dropcap' : '') + '">' + esc(text) + '</div></div>' +
        strip +
        '</div>' + footer('PEJABAT PENDIDIKAN DAERAH LIMBANG · SARAWAK', firstStoryPage + idx) + '</section>';
    });
    document.getElementById("magViewport").innerHTML = html;
  };
  window.handleAuthAction = async function() {
    if (!isSupabaseMode) { showStatus("Supabase backend tidak dapat dimuatkan. Buka laman melalui HTTP/HTTPS dan pastikan Internet tersedia.", "error"); return; }
    if (authUser) {
      try { await backendApi.logOut(); showStatus("Anda telah log keluar.", "info"); }
      catch (err) { showStatus("Log keluar gagal: " + err.message, "error"); }
      return;
    }
    document.getElementById("staffLoginModal").classList.add("open");
  };

  window.handleStaffLogin = async function(e) {
    e.preventDefault();
    var btn = document.getElementById("staffLoginSubmit");
    var error = document.getElementById("staffLoginError");
    btn.disabled = true; error.textContent = "";
    try {
      await backendApi.signIn(document.getElementById("staffEmail").value, document.getElementById("staffPassword").value);
      document.getElementById("staffLoginModal").classList.remove("open");
      document.getElementById("staffEmail").value = "";
      document.getElementById("staffPassword").value = "";
    } catch (err) {
      var message = err.code === "auth/invalid-credential" || err.code === "auth/wrong-password" ? "E-mel atau kata laluan tidak tepat." :
        err.code === "auth/unauthorized-domain" ? "Domain laman belum dibenarkan dalam Supabase Auth." :
        err.code === "auth/operation-not-allowed" ? "Log masuk Email/Password belum diaktifkan." : "Log masuk gagal: " + (err.message || "semak akaun dan tetapan Supabase Auth.");
      error.textContent = message;
    } finally { btn.disabled = false; }
  };

  if (isSupabaseMode) {
    backendApi.subscribeAuth(async function(user) {
      var checkVersion = ++authCheckVersion;
      var hasStaffAccess = false;
      authUser = user; isStaffUser = false;
      var authButton = document.getElementById("authButton");
      if (authButton) authButton.textContent = user ? "Log keluar staf" : "Log masuk staf";
      if (user) {
        try { hasStaffAccess = await backendApi.isStaff(user); }
        catch (err) { console.warn("Pengesahan staf gagal.", err); }
      }
      if (checkVersion !== authCheckVersion) return;
      isStaffUser = hasStaffAccess;
      showStatus("");
      window.renderAdminTable();
    });
  }

  try {
    window.loadAllData(true);
  } catch (e) {
    showStatus("Ralat permulaan skrip: " + e.message, "error");
  }
})();
