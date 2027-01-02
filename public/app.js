(function(){
        var loginForm=document.getElementById('login-form');
        var postForm=document.getElementById('post-form');
        var profileForm=document.getElementById('profile-form');
        var loginStatus=document.getElementById('login-status');
        var accountStatus=document.getElementById('account-status');
        var profileStatus=document.getElementById('profile-status');
        var accountView=document.getElementById('account-view');
        var postsContainer=document.getElementById('my-posts');
        var currentUser=null;
        var registrationMode=false;
        var pendingAvatar;
        var dailyQuotes=[
          'Ilmu yang mendekatkan kita pada kebaikan bukan hanya untuk disimpan, tetapi untuk diamalkan dan dibagikan.',
          'Langkah kecil yang dijaga dengan niat baik dapat membuka jalan bagi perubahan besar.',
          'Belajar dengan rendah hati, berbuat dengan tulus, dan bertumbuh bersama.'
        ];

        function setStatus(element,message){
          element.textContent=message;
        }

        function renderDailyQuote(){
          var quoteText=document.getElementById('daily-quote-text');
          var loginQuote=document.getElementById('login-daily-quote');
          if(!quoteText && !loginQuote) return;
          var today=new Date();
          var year=today.getFullYear();
          var month=today.getMonth();
          var day=today.getDate();
          var dayNumber=Math.floor(Date.UTC(year,month,day)/86400000);
          var quote=dailyQuotes[dayNumber%dailyQuotes.length];
          var date=today.toLocaleDateString('id-ID',{
            day:'numeric',
            month:'long',
            year:'numeric'
          });
          if(quoteText){
            quoteText.textContent=quote;
            document.getElementById('daily-quote-author').textContent='Refleksi QAF';
            document.getElementById('daily-quote-date').textContent=date;
          }
          if(loginQuote){
            loginQuote.textContent=quote;
            document.getElementById('login-daily-date').textContent=date;
          }
        }

        document.querySelectorAll('.tabs button').forEach(function(button){
          button.addEventListener('click',function(){
            document.querySelectorAll('.tabs button').forEach(function(tab){
              tab.setAttribute('aria-pressed',String(tab===button));
            });
            var category=button.dataset.k;
            document.querySelectorAll('#tulisan article').forEach(function(article){
              article.hidden=!(category==='semua'||article.dataset.k===category);
            });
          });
        });

        if('serviceWorker' in navigator){
          navigator.serviceWorker.register('/sw.js').catch(function(error){
            console.error('Service worker registration failed.',error);
          });
        }

        var menuToggle=document.querySelector('.menu-toggle');
        var menuPanel=document.getElementById('main-menu');
        if(menuToggle&&menuPanel){
          menuToggle.addEventListener('click',function(){
            var open=menuPanel.classList.toggle('open');
            menuToggle.setAttribute('aria-expanded',String(open));
            menuToggle.textContent=open?'×':'☰';
          });
        }

        if(!loginForm){
          renderDailyQuote();
          return;
        }

        function renderAvatar(avatar,displayName,email){
          var image=document.getElementById('profile-avatar-image');
          var initials=document.getElementById('profile-avatar-initials');
          initials.textContent=(displayName||email||'?').trim().slice(0,1).toUpperCase();
          image.hidden=!avatar;
          if(avatar) image.src=avatar;
          else image.removeAttribute('src');
        }

        async function apiRequest(path,options){
          var response=await fetch(path,Object.assign({
            headers:{'Content-Type':'application/json'},
            credentials:'same-origin'
          },options||{}));
          var result=await response.json();
          if(!response.ok) throw new Error(result.error||'Permintaan tidak berhasil.');
          return result;
        }

        async function renderPosts(){
          var result=await apiRequest('/api/posts');
          postsContainer.replaceChildren();
          if(result.posts.length===0){
            var empty=document.createElement('p');
            empty.className='lead';
            empty.textContent='Belum ada tulisan. Buat tulisan pertama Anda di formulir atas.';
            postsContainer.appendChild(empty);
            return;
          }
          result.posts.forEach(function(post){
            var article=document.createElement('article');
            var tag=document.createElement('span');
            var title=document.createElement('h3');
            var content=document.createElement('p');
            var date=document.createElement('p');
            tag.className='tag';
            tag.textContent=post.category;
            title.textContent=post.title;
            content.textContent=post.content;
            date.className='meta';
            date.textContent=new Date(post.createdAt).toLocaleString('id-ID');
            article.append(tag,title,content,date);
            postsContainer.appendChild(article);
          });
        }

        async function showAccount(user){
          currentUser=user;
          loginForm.hidden=!!user;
          accountView.hidden=!user;
          setStatus(loginStatus,'');
          if(!user) return;
          setStatus(accountStatus,'Masuk sebagai '+user.email+'. Memuat tulisan...');
          document.getElementById('profile-email').textContent=user.email;
          document.getElementById('profile-name').value=user.displayName||user.email.split('@')[0];
          document.getElementById('profile-bio').value=user.bio||'';
          document.getElementById('profile-avatar-file').value='';
          pendingAvatar=undefined;
          renderAvatar(user.avatar,user.displayName,user.email);
          setStatus(profileStatus,'');
          try{
            await renderPosts();
            setStatus(accountStatus,'Masuk sebagai '+user.email+'.');
            await renderWorkspace();
            await renderIbadah();
          }catch(error){
            setStatus(accountStatus,error.message||'Tulisan tidak dapat dimuat.');
          }
        }

        var ibadahItems=[
          {id:'subuh',group:'Shalat wajib',name:'Subuh',ref:'Al-Baqarah/2:238; HR. Bukhari & Muslim'},
          {id:'dzuhur',group:'Shalat wajib',name:'Dzuhur',ref:'Hud/11:114; HR. Bukhari & Muslim'},
          {id:'ashar',group:'Shalat wajib',name:'Ashar',ref:'Al-Baqarah/2:238; HR. Bukhari & Muslim'},
          {id:'maghrib',group:'Shalat wajib',name:'Maghrib',ref:'Al-Isra/17:78; HR. Bukhari & Muslim'},
          {id:'isya',group:'Shalat wajib',name:'Isya',ref:'An-Nur/24:58; HR. Bukhari & Muslim'},
          {id:'dhuha',group:'Shalat sunnah',name:'Dhuha',ref:'Ad-Dhuha/93:1-11; HR. Muslim'},
          {id:'rawatib',group:'Shalat sunnah',name:'Rawatib',ref:'HR. Bukhari & Muslim'},
          {id:'witir',group:'Shalat sunnah',name:'Witir',ref:'Al-Muzzammil/73:20; HR. Bukhari & Muslim'},
          {id:'tahajud',group:'Shalat sunnah',name:'Tahajud',ref:'Al-Isra/17:79; HR. Bukhari & Muslim'},
          {id:'quran',group:'Amalan sunnah',name:'Membaca Al-Qur’an',ref:'Al-Muzzammil/73:4; HR. Bukhari'},
          {id:'dzikir',group:'Amalan sunnah',name:'Dzikir pagi/petang',ref:'Al-Ahzab/33:41-42; HR. Abu Dawud & Tirmidzi'},
          {id:'sedekah',group:'Amalan sunnah',name:'Sedekah',ref:'Al-Baqarah/2:261; HR. Bukhari & Muslim'},
          {id:'puasa_sunnah',group:'Amalan sunnah',name:'Puasa sunnah',ref:'HR. Bukhari & Muslim'},
          {id:'silaturahmi',group:'Amalan sunnah',name:'Silaturahmi',ref:'An-Nisa/4:1; HR. Bukhari & Muslim'}
        ];

        var hijriCursor=null;
        var selectedIbadahDate=new Date();

        function localIso(date){
          var year=date.getFullYear();
          var month=String(date.getMonth()+1).padStart(2,'0');
          var day=String(date.getDate()).padStart(2,'0');
          return year+'-'+month+'-'+day;
        }

        function hijriParts(date){
          var formatter=new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn',{year:'numeric',month:'numeric',day:'numeric'});
          var parts=Object.fromEntries(formatter.formatToParts(date).filter(function(p){return p.type!=='literal';}).map(function(p){return [p.type,p.value];}));
          return {year:Number(parts.year),month:Number(parts.month),day:Number(parts.day)};
        }

        function hijriMonthName(cursor){
          var date=new Date(cursor.year,0,1);
          var formatter=new Intl.DateTimeFormat('id-ID-u-ca-islamic-umalqura',{month:'long',year:'numeric'});
          return formatter.format(new Date(Date.UTC(cursor.year,cursor.month,12)));
        }

        function renderHijriCalendar(){
          if(!hijriCursor) hijriCursor=hijriParts(new Date());
          var targetY=hijriCursor.year,targetM=hijriCursor.month;
          var anchor=new Date();
          var gregorianDates=[];
          for(var offset=-450;offset<=450;offset++){
            var date=new Date(anchor.getFullYear(),anchor.getMonth(),anchor.getDate()+offset);
            var h=hijriParts(date);
            if(h.year===targetY&&h.month===targetM) gregorianDates.push(date);
          }
          gregorianDates.sort(function(a,b){return a-b;});
          var title=new Intl.DateTimeFormat('id-ID-u-ca-islamic-umalqura',{month:'long',year:'numeric'});
          document.getElementById('hijri-month-title').textContent=gregorianDates.length?title.format(gregorianDates[0]):targetM+'/'+targetY+' Hijriah';
          document.getElementById('ibadah-hijri').textContent='Kalender Hijriah';
          var container=document.getElementById('hijri-days');
          container.replaceChildren();
          if(!gregorianDates.length){
            container.innerHTML='<p class="meta">Tanggal Hijriah untuk rentang ini tidak dapat ditampilkan.</p>';
            return;
          }
          for(var blank=0;blank<gregorianDates[0].getDay();blank++){
            var empty=document.createElement('span');
            empty.className='hijri-empty';
            container.appendChild(empty);
          }
          gregorianDates.forEach(function(date){
            var h=hijriParts(date);
            var button=document.createElement('button');
            button.type='button';
            button.className='hijri-day';
            if(localIso(date)===localIso(selectedIbadahDate)) button.classList.add('selected');
            button.innerHTML='<b>'+h.day+'</b><small>'+date.toLocaleDateString('id-ID',{day:'numeric',month:'short'})+'</small>';
            button.addEventListener('click',(function(chosen){
              return function(){
                selectedIbadahDate=new Date(chosen.getFullYear(),chosen.getMonth(),chosen.getDate());
                renderHijriCalendar();
                loadIbadahDate();
              };
            })(date));
            container.appendChild(button);
          });
          document.getElementById('hijri-selected-gregorian').textContent=selectedIbadahDate.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
        }

        async function loadIbadahDate(){
          var date=localIso(selectedIbadahDate);
          document.getElementById('hijri-selected-gregorian').textContent=selectedIbadahDate.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
          try{
            var result=await apiRequest('/api/ibadah?date='+encodeURIComponent(date));
            renderIbadahItems(result.records&&result.records[0]?result.records[0].items:{});
          }catch(error){
            setStatus(document.getElementById('ibadah-status'),error.message||'Catatan ibadah tidak dapat dimuat.');
          }
        }

        function renderIbadahItems(saved){
          var list=document.getElementById('ibadah-list');
          list.replaceChildren();
          var groups={};
          ibadahItems.forEach(function(item){(groups[item.group]||(groups[item.group]=[])).push(item);});
          Object.keys(groups).forEach(function(groupName){
            var section=document.createElement('section');
            section.innerHTML='<h4>'+groupName+'</h4>';
            groups[groupName].forEach(function(item){
              var label=document.createElement('label');
              label.className='ibadah-item';
              var input=document.createElement('input');
              input.type='checkbox';
              input.dataset.id=item.id;
              input.checked=!!saved[item.id];
              input.addEventListener('change',saveIbadah);
              var copy=document.createElement('span');
              copy.innerHTML='<b>'+item.name+'</b><small>'+item.ref+'</small>';
              label.append(input,copy);
              section.appendChild(label);
            });
            list.appendChild(section);
          });
        }

        async function saveIbadah(){
          var items={};
          document.querySelectorAll('#ibadah-list input[data-id]').forEach(function(input){items[input.dataset.id]=input.checked;});
          try{
            await apiRequest('/api/ibadah',{method:'PUT',body:JSON.stringify({date:localIso(selectedIbadahDate),items:items})});
            setStatus(document.getElementById('ibadah-status'),'Catatan ibadah tersimpan.');
          }catch(error){
            setStatus(document.getElementById('ibadah-status'),error.message||'Catatan ibadah tidak dapat disimpan.');
          }
        }

        async function renderIbadah(){
          var today=new Date();
          selectedIbadahDate=today;
          hijriCursor=hijriParts(today);
          renderHijriCalendar();
          await loadIbadahDate();
        }

        document.getElementById('hijri-prev').addEventListener('click',function(){
          hijriCursor.month--;
          if(hijriCursor.month<1){hijriCursor.month=12;hijriCursor.year--;}
          renderHijriCalendar();
        });
        document.getElementById('hijri-next').addEventListener('click',function(){
          hijriCursor.month++;
          if(hijriCursor.month>12){hijriCursor.month=1;hijriCursor.year++;}
          renderHijriCalendar();
        });

        var roleNames={
          participant:'User participant',
          pengurus_umum:'Pengurus umum',
          ketua_divisi:'Ketua divisi',
          admin:'Admin'
        };

        function escapeHtml(value){
          var element=document.createElement('div');
          element.textContent=value==null?'':String(value);
          return element.innerHTML;
        }

        async function renderWorkspace(){
          var result=await apiRequest('/api/workspace');
          var role=result.user.role;
          document.getElementById('role-badge').textContent=roleNames[role]||role;
          var content=document.getElementById('workspace-content');
          content.replaceChildren();

          var mindMapCard='<article class="workspace-card mind-map-card">'+
            '<img class="mind-map-preview" src="/mind-map-qaf.png" alt="Mind map Qalbu Action Forum">'+
            '<div>'+
              '<p class="workspace-kicker">MIND MAP QAF</p>'+
              '<h4>Peta arah gerakan</h4>'+
              '<p>Buka desain mind map Canva untuk melihat hubungan visi, misi, dan arah pengembangan QAF.</p>'+
              '<a class="btn secondary" href="https://canva.link/k5pbyr0igz2rb8z" target="_blank" rel="noopener noreferrer">Buka mind map Canva</a>'+
            '</div>'+
          '</article>';

          if(role==='participant'){
            content.innerHTML=mindMapCard+'<p class="workspace-empty">Gunakan formulir tulisan di atas untuk menuangkan tulisan dan postingan Anda.</p>';
            return;
          }

          var programAllowed=['pengurus_umum','ketua_divisi','admin'].includes(role);
          var html=mindMapCard;
          if(programAllowed){
            html+='<form id="program-form" class="account-form workspace-form">'+
              '<h4>Buat usulan/rancangan program</h4>'+
              '<label>Judul program<input name="title" maxlength="160" required></label>'+
              '<label>Divisi<input name="division" maxlength="80" required></label>'+
              '<label>Penjelasan<textarea name="description" maxlength="5000" required></textarea></label>'+
              (role==='ketua_divisi'||role==='admin'
                ?'<label>Rancangan penjelasan<textarea name="plan" maxlength="5000"></textarea></label>'+
                  '<label>Diagram/struktur (Markdown atau teks)<textarea name="diagram" maxlength="5000" placeholder="Contoh:\nKetua -> Koordinator -> Anggota"></textarea></label>'
                :'<input name="plan" type="hidden" value=""><input name="diagram" type="hidden" value="">')+
              '<button class="btn" type="submit">'+(role==='pengurus_umum'?'Ajukan usulan':'Simpan rancangan')+'</button>'+
              '</form>';
          }

          html+='<h4>Program</h4><div class="program-list">';
          (result.programs||[]).forEach(function(program){
            html+='<article class="workspace-card">'+
              '<div class="workspace-card-head"><b>'+escapeHtml(program.title)+'</b><span>'+escapeHtml(program.status)+'</span></div>'+
              '<p>'+escapeHtml(program.description)+'</p>'+
              '<p class="meta">'+escapeHtml(program.division)+' · '+escapeHtml(program.authorName)+'</p>';
            if(program.plan) html+='<p><b>Rancangan:</b><br>'+escapeHtml(program.plan).replace(/\n/g,'<br>')+'</p>';
            if(program.diagram) html+='<pre class="program-diagram">'+escapeHtml(program.diagram)+'</pre>';
            if(role==='ketua_divisi'||role==='admin'){
              if(program.status!=='approved') html+='<button class="btn secondary approve-program" data-id="'+escapeHtml(program.id)+'" type="button">Setujui program</button>';
            }
            html+='</article>';
          });
          html+='</div>';

          if(role==='ketua_divisi'||role==='admin'){
            html+='<form id="evaluation-form" class="account-form workspace-form">'+
              '<h4>Penilaian kinerja anggota</h4>'+
              '<label>Anggota<select name="memberId" required><option value="">Pilih anggota</option>'+
              (result.users||[]).map(function(user){return '<option value="'+escapeHtml(user.id)+'">'+escapeHtml(user.displayName)+' ('+escapeHtml(user.email)+')</option>';}).join('')+
              '</select></label>'+
              '<label>Nilai (0–100)<input name="score" type="number" min="0" max="100" required></label>'+
              '<label>Catatan<textarea name="note" maxlength="2000"></textarea></label>'+
              '<button class="btn" type="submit">Simpan penilaian</button></form>';
          }

          if(role==='admin'){
            html+='<h4>Kontrol pengguna</h4><div class="admin-users">';
            (result.users||[]).forEach(function(user){
              html+='<div class="admin-user"><b>'+escapeHtml(user.displayName)+'</b><span>'+escapeHtml(user.email)+'</span>'+
                '<label>Peran<select class="admin-role" data-id="'+escapeHtml(user.id)+'">'+
                ['participant','pengurus_umum','ketua_divisi','admin'].map(function(value){return '<option value="'+value+'" '+(user.role===value?'selected':'')+'>'+roleNames[value]+'</option>';}).join('')+
                '</select></label>'+
                '<button class="btn secondary admin-status" data-id="'+escapeHtml(user.id)+'" data-status="'+(user.status==='blocked'?'active':'blocked')+'" type="button">'+(user.status==='blocked'?'Aktifkan':'Blokir')+'</button></div>';
            });
            html+='</div><h4>Pemantauan error</h4><div class="error-list">'+
              ((result.errors||[]).length?(result.errors||[]).map(function(error){return '<p><b>'+escapeHtml(error.status)+'</b> · '+escapeHtml(error.at)+'<br>'+escapeHtml(error.message)+'</p>';}).join(''):'<p class="meta">Belum ada error tercatat.</p>')+'</div>';
          }
          content.innerHTML=html;

          var programForm=document.getElementById('program-form');
          if(programForm) programForm.addEventListener('submit',async function(event){
            event.preventDefault();
            var data=new FormData(programForm);
            try{
              await apiRequest('/api/programs',{method:'POST',body:JSON.stringify(Object.fromEntries(data.entries()))});
              setStatus(accountStatus,'Program berhasil disimpan.');
              await renderWorkspace();
            }catch(error){setStatus(accountStatus,error.message);}
          });

          content.querySelectorAll('.approve-program').forEach(function(button){
            button.addEventListener('click',async function(){
              try{await apiRequest('/api/programs/'+button.dataset.id+'/approve',{method:'PATCH',body:'{}'});await renderWorkspace();}
              catch(error){setStatus(accountStatus,error.message);}
            });
          });

          var evaluationForm=document.getElementById('evaluation-form');
          if(evaluationForm) evaluationForm.addEventListener('submit',async function(event){
            event.preventDefault();
            var data=new FormData(evaluationForm);
            try{
              await apiRequest('/api/evaluations',{method:'POST',body:JSON.stringify({memberId:data.get('memberId'),score:data.get('score'),note:data.get('note')})});
              setStatus(accountStatus,'Penilaian berhasil disimpan.');
              evaluationForm.reset();
            }catch(error){setStatus(accountStatus,error.message);}
          });

          content.querySelectorAll('.admin-role').forEach(function(select){
            select.addEventListener('change',async function(){
              try{await apiRequest('/api/admin/users/'+select.dataset.id,{method:'PATCH',body:JSON.stringify({role:select.value})});await renderWorkspace();}
              catch(error){setStatus(accountStatus,error.message);}
            });
          });
          content.querySelectorAll('.admin-status').forEach(function(button){
            button.addEventListener('click',async function(){
              try{await apiRequest('/api/admin/users/'+button.dataset.id,{method:'PATCH',body:JSON.stringify({status:button.dataset.status})});await renderWorkspace();}
              catch(error){setStatus(accountStatus,error.message);}
            });
          });
        }

        document.getElementById('profile-avatar-file').addEventListener('change',function(event){
          var file=event.target.files[0];
          if(!file) return;
          if(!['image/png','image/jpeg','image/webp'].includes(file.type)){
            event.target.value='';
            setStatus(profileStatus,'Pilih gambar PNG, JPEG, atau WebP.');
            return;
          }
          if(file.size>2*1024*1024){
            event.target.value='';
            setStatus(profileStatus,'Ukuran foto maksimal 2 MB.');
            return;
          }
          var reader=new FileReader();
          reader.addEventListener('load',function(){
            pendingAvatar=reader.result;
            renderAvatar(pendingAvatar,document.getElementById('profile-name').value,currentUser.email);
            setStatus(profileStatus,'Pratinjau foto siap. Simpan profil untuk menerapkan perubahan.');
          });
          reader.addEventListener('error',function(){
            event.target.value='';
            setStatus(profileStatus,'Foto tidak dapat dibaca. Coba pilih file lain.');
          });
          reader.readAsDataURL(file);
        });

        document.getElementById('remove-avatar').addEventListener('click',function(){
          if(!currentUser) return;
          pendingAvatar=null;
          document.getElementById('profile-avatar-file').value='';
          renderAvatar(null,document.getElementById('profile-name').value,currentUser.email);
          setStatus(profileStatus,'Foto akan dihapus setelah profil disimpan.');
        });

        profileForm.addEventListener('submit',async function(event){
          event.preventDefault();
          if(!currentUser) return;
          var formData=new FormData(profileForm);
          try{
            var result=await apiRequest('/api/profile',{
              method:'PATCH',
              body:JSON.stringify({
                displayName:formData.get('displayName'),
                bio:formData.get('bio'),
                avatar:pendingAvatar===undefined?currentUser.avatar:pendingAvatar
              })
            });
            currentUser=result.user;
            document.getElementById('profile-email').textContent=currentUser.email;
            pendingAvatar=undefined;
            renderAvatar(currentUser.avatar,currentUser.displayName,currentUser.email);
            document.getElementById('profile-avatar-file').value='';
            setStatus(profileStatus,'Profil berhasil disimpan.');
          }catch(error){
            setStatus(profileStatus,error.message||'Profil tidak dapat disimpan.');
          }
        });

        document.getElementById('register-button').addEventListener('click',function(){
          registrationMode=!registrationMode;
          document.getElementById('register-role-wrap').hidden=!registrationMode;
          document.getElementById('register-admin-code-wrap').hidden=true;
          document.getElementById('login-submit').textContent=registrationMode?'Daftar':'Masuk';
          document.getElementById('register-button').textContent=registrationMode?'Kembali ke login':'Buat akun baru';
          document.getElementById('login-password').autocomplete=registrationMode?'new-password':'current-password';
          setStatus(loginStatus,registrationMode?'Kata sandi minimal 10 karakter.':'');
        });

        document.getElementById('register-role').addEventListener('change',function(){
          document.getElementById('register-admin-code-wrap').hidden=this.value!=='admin';
        });

        loginForm.addEventListener('submit',async function(event){
          event.preventDefault();
          var email=document.getElementById('login-email').value.trim().toLowerCase();
          var password=document.getElementById('login-password').value;
          try{
            var result=await apiRequest(registrationMode?'/api/register':'/api/login',{
              method:'POST',
              body:JSON.stringify({
                email:email,
                password:password,
                role:registrationMode?document.getElementById('register-role').value:undefined,
                adminCode:registrationMode&&document.getElementById('register-role').value==='admin'
                  ?document.getElementById('register-admin-code').value:undefined
              })
            });
            document.getElementById('login-password').value='';
            loginForm.reset();
            registrationMode=false;
            document.getElementById('login-submit').textContent='Masuk';
            document.getElementById('register-button').textContent='Buat akun baru';
            document.getElementById('register-role-wrap').hidden=true;
            document.getElementById('register-admin-code-wrap').hidden=true;
            document.getElementById('register-admin-code').value='';
            await showAccount(result.user);
          }catch(error){
            setStatus(loginStatus,error.message||'Tidak dapat masuk ke server.');
          }
        });

        postForm.addEventListener('submit',async function(event){
          event.preventDefault();
          if(!currentUser) return;
          var formData=new FormData(postForm);
          try{
            await apiRequest('/api/posts',{
              method:'POST',
              body:JSON.stringify({
                title:formData.get('title'),
                category:formData.get('category'),
                content:formData.get('content')
              })
            });
            postForm.reset();
            setStatus(accountStatus,'Tulisan berhasil disimpan.');
            await renderPosts();
          }catch(error){
            setStatus(accountStatus,error.message||'Tulisan tidak dapat disimpan.');
          }
        });

        document.getElementById('logout-button').addEventListener('click',async function(){
          try{
            await apiRequest('/api/logout',{method:'POST',body:'{}'});
            await showAccount(null);
            setStatus(loginStatus,'Anda telah keluar.');
          }catch(error){
            setStatus(accountStatus,error.message||'Tidak dapat keluar dari akun.');
          }
        });

        var deferredInstallPrompt=null;
        var installButton=document.getElementById('install-app');
        var iosInstallHelp=document.getElementById('ios-install-help');
        var iosDevice=/iPad|iPhone|iPod/.test(navigator.userAgent);
        var standalone=window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone;
        if(!standalone && iosDevice && iosInstallHelp) iosInstallHelp.hidden=false;
        window.addEventListener('beforeinstallprompt',function(event){
          event.preventDefault();
          deferredInstallPrompt=event;
          if(installButton) installButton.hidden=false;
        });
        if(installButton){
          installButton.addEventListener('click',async function(){
            if(!deferredInstallPrompt) return;
            deferredInstallPrompt.prompt();
            await deferredInstallPrompt.userChoice;
            deferredInstallPrompt=null;
            installButton.hidden=true;
          });
        }
        window.addEventListener('appinstalled',function(){
          if(installButton) installButton.hidden=true;
          if(iosInstallHelp) iosInstallHelp.hidden=true;
        });

        renderDailyQuote();
        apiRequest('/api/me')
          .then(function(result){return showAccount(result.user);})
          .catch(function(error){
            setStatus(loginStatus,error.message||'Backend tidak dapat dihubungi. Jalankan server terlebih dahulu.');
          });
      })();
