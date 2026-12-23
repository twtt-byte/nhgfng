/*
  Author: Yuval Greenfield (http://uberpython.wordpress.com)
  Modifier to E621P: SilentDeath1 (https://github.com/SilentDeath1/e621p)

  You can save the HTML file and use it locally btw like so:
    file:///wherever/index.html?tags=wolf

  Favicon by Double-J designs http://www.iconfinder.com/icondetails/68600/64/_icon
  HTML based on http://demo.marcofolio.net/fullscreen_image_slider/
  Author of slideshow base :      Marco Kuiper (http://www.marcofolio.net/)
*/

// TODO: refactor all the globals to use the ep object's namespace.
var ep = {};
ep.debug = true;

// Speed of the animation
var animationSpeed = 1000;
var shouldAutoNextSlide = true;
var timeToNextSlideImg = 4000;
var timeToNextSlideGif = 6000;
var timeToNextSlideVid = 8000;

var isVideoControls = false;
var isVideoMuted = true;
var isRandomVideoStart = false;
var isVideoLoopToTimer = false;

var noMoreData = false; // Флаг, который скажет нам остановить поиск
var cookieDays = 300;

// These vars are used for AJAX Url.
var e621pTags = '';
var e621pLimit = 10;
var e621pPageNumber = 1;
var e621pRating = '';

var e621pDescending = true;
var e621pAfterId = 0;

// These variables are used to decide if there is more data from the API.
var e621pFailedImageNumber = 0;
var e621pSuccessImageNumber = 0;
var MAX_SLIDES = 400;
var loadedIds = new Set(); // Хранилище уникальных ID
var playDirection = 1; // 1 = двигаемся вперед, -1 = двигаемся назад

// Variable to store the images we need to set as background
// which also includes some text and url's.
ep.photos = [];

// 0-based index to set which picture to show first
// init to -1 until the first image is loaded
var activeIndex = -1;


// IE doesn't have indexOf, wtf...
if (!Array.indexOf) {
    Array.prototype.indexOf = function (obj) {
        for (var i = 0; i < this.length; i++) {
            if (this[i] == obj) {
                return i;
            }
        }
        return -1;
    };
}

// IE doesn't have console.log and fails, wtf...
// usage: log('inside coolFunc',this,arguments);
// http://paulirish.com/2009/log-a-lightweight-wrapper-for-consolelog/
window.log = function () {
    log.history = log.history || []; // store logs to an array for reference
    log.history.push(arguments);
    if (this.console) {
        console.log(Array.prototype.slice.call(arguments));
    }
};

function shuffle(array) {
    var currentIndex = array.length, temporaryValue, randomIndex;
    while (0 !== currentIndex) {
        randomIndex = Math.floor(Math.random() * currentIndex);
        currentIndex -= 1;
        temporaryValue = array[currentIndex];
        array[currentIndex] = array[randomIndex];
        array[randomIndex] = temporaryValue;
    }
    return array;
}

$(function () {

    $("#subredditUrl").text("Loading E621 Slideshow");
    $("#navboxTitle").text("Loading E621 Slideshow");

    //Get Query Variables From URL.

    if (getQueryVariable("tags") == '') {
        e621pTags = '';
        console.log('You can search specific tags by specifying ?tags= in the URL e.g. /?tags=wolf&page=1&limit=10');
    } else {
        e621pTags = getQueryVariable("tags");
    }

    if (getQueryVariable("page") == 0) {
        e621pPageNumber = 1;
        console.log('You can select a specific page for results by specifying ?page= in the URL e.g. /?tags=wolf&page=1&limit=10');
    } else {
        e621pPageNumber = getQueryVariable("page");
    }

    if (getQueryVariable("limit") == 0) {
        e621pLimit = 5;
        console.log('You can specify images per load cycle by specifying ?limit= in the URL e.g. /?tags=wolf&page=1&limit=10');
    } else {
        e621pLimit = getQueryVariable("limit");
    }

    fadeoutWhenIdle = true;
    var setupFadeoutOnIdle = function () {
        $('.fadeOnIdle').fadeTo('fast', 0);
        var navboxVisible = false;
        var fadeoutTimer = null;
        var fadeoutFunction = function () {
            navboxVisible = false;
            if (fadeoutWhenIdle) {
                $('.fadeOnIdle').fadeTo('slow', 0);
            }
        };
        $("body").mousemove(function () {
            if (navboxVisible) {
                clearTimeout(fadeoutTimer);
                fadeoutTimer = setTimeout(fadeoutFunction, 2000);
                return;
            }
            navboxVisible = true;
            $('.fadeOnIdle').fadeTo('fast', 1);
            fadeoutTimer = setTimeout(fadeoutFunction, 2000);
        });
    };
    // this fadeout was really inconvenient on mobile phones
    // and instead the minimize buttons should be used.
    //setupFadeoutOnIdle();

    var nextSlideTimeoutId = null;

    var loadingNextImages = false;

    function nextSlide() {
        if (playDirection === 1) {
            // Движение ВПЕРЕД
            if (!nsfw) {
                for (var i = activeIndex + 1; i < ep.photos.length; i++) {
                    if (!ep.photos[i].over18) return startAnimation(i);
                }
            }
            if (isLastImage(activeIndex)) {
                // Если картинок MAX_SLIDES (или больше не грузятся), разворачиваемся
                if (ep.photos.length >= MAX_SLIDES || (!loadingNextImages && ep.photos.length > 1)) {
                    playDirection = -1;
                    return nextSlide(); // вызываем себя, чтобы пойти назад
                } else if (!loadingNextImages) {
                    return startAnimation(0);
                }
            }
            startAnimation(activeIndex + 1);
        } else {
            // Движение НАЗАД (с конца в начало)
            if (!nsfw) {
                for (var i = activeIndex - 1; i >= 0; i--) {
                    if (!ep.photos[i].over18) return startAnimation(i);
                }
            }
            // Если дошли до первой картинки — снова идем вперед
            if (activeIndex <= 0) {
                playDirection = 1;
                return nextSlide();
            }
            startAnimation(activeIndex - 1);
        }
    }

    function prevSlide() {
        if (playDirection === 1) {
            if (!nsfw) {
                for (var i = activeIndex - 1; i >= 0; i--) {
                    if (!ep.photos[i].over18) return startAnimation(i);
                }
            }
            startAnimation(activeIndex <= 0 ? ep.photos.length - 1 : activeIndex - 1);
        } else {
            if (!nsfw) {
                for (var i = activeIndex + 1; i < ep.photos.length; i++) {
                    if (!ep.photos[i].over18) return startAnimation(i);
                }
            }
            startAnimation(isLastImage(activeIndex) ? 0 : activeIndex + 1);
        }
    }

    var autoNextSlide = function () {
        if (shouldAutoNextSlide) {
            // startAnimation takes care of the setTimeout
            nextSlide();
        }
    };

    function getQueryVariable(variable) {
        const url = new URL(window.location);
        const value = url.searchParams.get(variable);
        return value || false;
    }

    function open_in_background(selector) {
        var link = $(selector)[0];

        if (navigator.userAgent.match(/msie/i) || navigator.userAgent.match(/trident/i) || navigator.userAgent.match(/firefox/i)) {
            window.open(link.href, '_blank');
        } else {
            var mev = document.createEvent("MouseEvents");
            mev.initMouseEvent("click", true, true, window, 0, 0, 0, 0, 0, true, false, false, true, 0, null);
            link.dispatchEvent(mev);
        }
    }

    $("#pictureSlider").touchwipe({
        wipeLeft: function () {
            nextSlide();
        },
        wipeRight: function () {
            prevSlide();
        },
        wipeUp: function () {
            nextSlide();
        },
        wipeDown: function () {
            prevSlide();
        },
        min_move_x: 20,
        min_move_y: 20,
        preventDefaultEvents: false
    });

    var OPENSTATE_ATTR = "data-openstate";
    $('.collapser').click(function () {
        var state = $(this).attr(OPENSTATE_ATTR);
        if (state == "open") {
            $(this).text("+");
            var arrowLeftPoint = $(this).position().left;
            $(this).parent().animate({
                left: "-" + arrowLeftPoint + "px"
            });
            $(this).attr(OPENSTATE_ATTR, "closed");
        } else {
            $(this).text("-");
            $(this).parent().animate({
                left: "0px"
            });
            $(this).attr(OPENSTATE_ATTR, "open");
        }
    });

    var imageCache = {}; // Хранилище (Кэш)
    var PRELOAD_AHEAD = 2; // Сколько грузить вперед
    var KEEP_BEHIND = 0;   // Сколько хранить позади

    function updatePreloadCache(currentIndex) {
        if (ep.photos.length === 0) return;

        var indicesToKeep = [];
        var len = ep.photos.length;

        // Вычисляем нужные индексы в зависимости от направления (playDirection)
        for (var i = -KEEP_BEHIND; i <= PRELOAD_AHEAD; i++) {
            var targetIdx = (currentIndex + (i * playDirection)) % len;
            if (targetIdx < 0) targetIdx += len;
            indicesToKeep.push(targetIdx);
        }

        // 1. Очищаем из памяти картинки, которые не попали в наш "пузырь"
        for (var key in imageCache) {
            if (indicesToKeep.indexOf(parseInt(key)) === -1) {
                if (imageCache[key] instanceof Image) {
                    imageCache[key].src = "";
                }
                delete imageCache[key];
                $('#numberButton' + (parseInt(key) + 1)).removeClass('loaded');
            }
        }

        // 2. Предзагружаем нужные картинки, которых еще нет в кэше
        indicesToKeep.forEach(function (idx) {
            if (!imageCache[idx]) {
                var photo = ep.photos[idx];
                if (photo) {
                    if (!photo.isVideo) {
                        var img = new Image();
                        img.onload = function () {
                            $('#numberButton' + (idx + 1)).addClass('loaded');
                        };
                        img.src = photo.url;
                        imageCache[idx] = img;
                    } else {
                        var videoPreload = document.createElement('video');
                        videoPreload.preload = 'auto';
                        videoPreload.muted = true;
                        videoPreload.playsInline = true;
                        videoPreload.style.display = 'none';

                        videoPreload.onloadeddata = function () {
                            $('#numberButton' + (idx + 1)).addClass('loaded');
                        };

                        videoPreload.src = photo.url;
                        videoPreload.load();
                        imageCache[idx] = videoPreload;
                    }
                }
            }
        });
    }

    var setCookie = function (c_name, value, exdays) {
        var exdate = new Date();
        exdate.setDate(exdate.getDate() + exdays);
        var c_value = escape(value) + ((exdays === null) ? "" : "; expires=" + exdate.toUTCString());
        document.cookie = c_name + "=" + c_value;
    };

    var getCookie = function (c_name) {
        var i, x, y;
        var cookiesArray = document.cookie.split(";");
        for (i = 0; i < cookiesArray.length; i++) {
            x = cookiesArray[i].substr(0, cookiesArray[i].indexOf("="));
            y = cookiesArray[i].substr(cookiesArray[i].indexOf("=") + 1);
            x = x.replace(/^\s+|\s+$/g, "");
            if (x == c_name) {
                return unescape(y);
            }
        }
    };

    var resetNextSlideTimer = function () {
        clearTimeout(nextSlideTimeoutId);
        if (shouldAutoNextSlide && activeIndex >= 0 && ep.photos.length > 0) {
            var currentPhoto = ep.photos[activeIndex];
            var timeToUse = timeToNextSlideImg;

            if (currentPhoto) {
                if (currentPhoto.isVideo) {
                    timeToUse = timeToNextSlideVid;
                } else if (currentPhoto.url.indexOf('.gif') > -1) {
                    timeToUse = timeToNextSlideGif;
                }
            }
            nextSlideTimeoutId = setTimeout(autoNextSlide, timeToUse);
        }
    };

    shouldAutoNextSlideCookie = "shouldAutoNextSlideCookie";

    var toggleFullScreen = function () {
        var elem = document.getElementById('page');
        if (document.fullscreenElement ||
            document.mozFullScreenElement || document.webkitFullscreenElement || document.msFullscreenElement) {
            if (document.exitFullscreen) {
                document.exitFullscreen();
            } else if (document.msExitFullscreen) {
                document.msExitFullscreen();
            } else if (document.mozCancelFullScreen) {
                document.mozCancelFullScreen();
            } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
            }
        } else {
            if (elem.requestFullscreen) {
                elem.requestFullscreen();
            } else if (elem.msRequestFullscreen) {
                elem.msRequestFullscreen();
            } else if (elem.mozRequestFullScreen) {
                elem.mozRequestFullScreen();
            } else if (elem.webkitRequestFullscreen) {
                elem.webkitRequestFullscreen(Element.ALLOW_KEYBOARD_INPUT);
            }
        }
    };

    var updateNsfw = function () {
        nsfw = $("#nsfw").is(':checked');
        saveSetting("nsfwCookie", nsfw);
    };

    var updateOrder = function () {
        e621pDescending = $("#descending").is(':checked');
        saveSetting("orderCookie", e621pDescending);
    };

    var updateAutoNext = function () {
        shouldAutoNextSlide = $("#autoNextSlide").is(':checked');
        saveSetting("shouldAutoNextSlideCookie", shouldAutoNextSlide);
        resetNextSlideTimer();
    };

    var updateVideoMuted = function () {
        isVideoMuted = $("#videoMutedToggle").is(':checked');
        saveSetting("videoMutedCookie", isVideoMuted);
    };

    var updateVideoControls = function () {
        isVideoControls = $("#videoControlsToggle").is(':checked');
        saveSetting("videoControlsCookie", isVideoControls);
    };

    var updateRandomVideoTime = function () {
        isRandomVideoStart = $("#randomVideoTimeToggle").is(':checked');
        saveSetting("randomVideoTimeCookie", isRandomVideoStart);
    };

    var updateVideoLoop = function () {
        isVideoLoopToTimer = $("#videoLoopToggle").is(':checked');
        saveSetting("videoLoopCookie", isVideoLoopToTimer);
    };

    var updatePreloadAhead = function () {
        var val = $('#preloadAheadInput').val();
        PRELOAD_AHEAD = parseInt(val);
        if (isNaN(PRELOAD_AHEAD) || PRELOAD_AHEAD < 0) {
            PRELOAD_AHEAD = 0;
        }
        saveSetting("preloadAheadCookie", PRELOAD_AHEAD);
        if (activeIndex >= 0) {
            updatePreloadCache(activeIndex);
        }
    };

    var initState = function () {
        // Загрузка NSFW
        nsfw = (loadSetting("nsfwCookie", "true") === "true");
        $("#nsfw").prop("checked", nsfw);
        $('#nsfw').change(updateNsfw);

        // Загрузка порядка сортировки
        e621pDescending = (loadSetting("orderCookie", "true") === "true");
        $("#descending").prop("checked", e621pDescending);
        $('#descending').change(updateOrder);

        // Загрузка Auto Next
        shouldAutoNextSlide = (loadSetting("shouldAutoNextSlideCookie", "true") === "true");
        $("#autoNextSlide").prop("checked", shouldAutoNextSlide);
        $('#autoNextSlide').change(updateAutoNext);

        // Загрузка Video Controls
        isVideoControls = (loadSetting("videoControlsCookie", "false") === "true");
        $("#videoControlsToggle").prop("checked", isVideoControls);
        $('#videoControlsToggle').change(updateVideoControls);

        // Загрузка Mute
        isVideoMuted = (loadSetting("videoMutedCookie", "true") === "true");
        $("#videoMutedToggle").prop("checked", isVideoMuted);
        $('#videoMutedToggle').change(updateVideoMuted);

        // Загрузка Random Video Time Start
        isRandomVideoStart = (loadSetting("randomVideoTimeCookie", "false") === "true");
        $("#randomVideoTimeToggle").prop("checked", isRandomVideoStart);
        $('#randomVideoTimeToggle').change(updateRandomVideoTime);

        // Загрузка Loop to Timer
        isVideoLoopToTimer = (loadSetting("videoLoopCookie", "false") === "true");
        $("#videoLoopToggle").prop("checked", isVideoLoopToTimer);
        $('#videoLoopToggle').change(updateVideoLoop);

        // Загрузка интервалов времени (Img, GIF, Video)
        var valImg = loadSetting("timeImgCookie", "4");
        $('#timeImg').val(valImg);
        timeToNextSlideImg = (parseInt(valImg) || 4) * 1000;

        var valGif = loadSetting("timeGifCookie", "6");
        $('#timeGif').val(valGif);
        timeToNextSlideGif = (parseInt(valGif) || 6) * 1000;

        var valVid = loadSetting("timeVidCookie", "8");
        $('#timeVid').val(valVid);
        timeToNextSlideVid = (parseInt(valVid) || 8) * 1000;

        $('#timeImg').on('change keyup', function () {
            var val = $(this).val();
            timeToNextSlideImg = (parseInt(val) || 4) * 1000;
            saveSetting("timeImgCookie", val);
            resetNextSlideTimer();
        });
        $('#timeGif').on('change keyup', function () {
            var val = $(this).val();
            timeToNextSlideGif = (parseInt(val) || 6) * 1000;
            saveSetting("timeGifCookie", val);
            resetNextSlideTimer();
        });
        $('#timeVid').on('change keyup', function () {
            var val = $(this).val();
            timeToNextSlideVid = (parseInt(val) || 8) * 1000;
            saveSetting("timeVidCookie", val);
            resetNextSlideTimer();
        });

        var valPreload = loadSetting("preloadAheadCookie", "2");
        $('#preloadAheadInput').val(valPreload);
        PRELOAD_AHEAD = parseInt(valPreload);
        if (isNaN(PRELOAD_AHEAD) || PRELOAD_AHEAD < 0) {
            PRELOAD_AHEAD = 2;
        }
        $('#preloadAheadInput').on('change keyup', updatePreloadAhead);

        $('#fullScreenButton').click(toggleFullScreen);
        $('#prevButton').click(prevSlide);
        $('#nextButton').click(nextSlide);
    };

    var addNumberButton = function (numberButton) {
        var navboxUls = $(".navbox ul");
        var thisNavboxUl = navboxUls[navboxUls.length - 1];

        var newListItem = $("<li />").appendTo(thisNavboxUl);
        numberButton.appendTo(newListItem);

        navboxUls.append(document.createTextNode(' '));
    };

    var addImageSlide = function (pic) {
        pic.isVideo = false;
        var ext = pic.url.substr(pic.url.lastIndexOf('.') + 1).toLowerCase();
        if (pic.url.indexOf('gfycat.com') >= 0 || ext === "webm" || ext === "mp4") {
            pic.isVideo = true;
            e621pSuccessImageNumber++;
        } else if (isImageExtension(pic.url)) {
            e621pSuccessImageNumber++;
        } else {
            var betterUrl = tryConvertUrl(pic.url);
            if (betterUrl !== '') {
                pic.url = betterUrl;
                e621pSuccessImageNumber++;
            } else {
                if (ep.debug) {
                    reason = ('Picture isn\'t a usable format.');
                    console.log('Failed: ' + pic.url + ' Reason: ' + reason);
                    e621pFailedImageNumber++;
                }
                return;
            }
        }

        ep.foundOneImage = true;

        ep.photos.push(pic);

        var i = ep.photos.length - 1;
        var numberButton = $("<a />").html(i + 1)
            .data("index", i)
            .attr("title", ep.photos[i].title)
            .attr("id", "numberButton" + (i + 1));
        if (pic.over18) {
            numberButton.addClass("over18");
        }
        numberButton.click(function () {
            showImage($(this));
        });
        numberButton.addClass("numberButton");
        addNumberButton(numberButton);
    };

    var arrow = {
        left: 37,
        up: 38,
        right: 39,
        down: 40
    };
    var ONE_KEY = 49;
    var NINE_KEY = 57;
    var SPACE = 32;
    var PAGEUP = 33;
    var PAGEDOWN = 34;
    var ENTER = 13;
    var A_KEY = 65;
    var C_KEY = 67;
    var F_KEY = 70;
    var I_KEY = 73;
    var R_KEY = 82;
    var T_KEY = 84;

    $(document).keyup(function (e) {
        if (e.ctrlKey) {
            return;
        }

        var code = (e.keyCode ? e.keyCode : e.which);

        switch (code) {
            case C_KEY:
                break;
            case T_KEY:
                break;
            case A_KEY:
                break;
            case I_KEY:
                break;
            case R_KEY:
                break;
            case F_KEY:
                break;
            case PAGEUP:
            case arrow.left:
            case arrow.up:
                return prevSlide();
            case PAGEDOWN:
            case arrow.right:
            case arrow.down:
            case SPACE:
                return nextSlide();
        }
    });

    var showImage = function (docElem) {
        var imageIndex = docElem.data("index");
        startAnimation(imageIndex);
    };

    var isLastImage = function (imageIndex) {
        if (nsfw) {
            return imageIndex == ep.photos.length - 1;
        } else {
            for (var i = imageIndex + 1; i < ep.photos.length; i++) {
                if (!ep.photos[i].over18) {
                    return false;
                }
            }
            return true;
        }
    };

    var isAnimating = false;
    var startAnimation = function (imageIndex) {
        if (activeIndex == imageIndex || imageIndex > ep.photos.length - 1 || imageIndex < 0 || isAnimating || ep.photos.length == 0) {
            return;
        }

        updatePreloadCache(imageIndex);
        isAnimating = true;

        var oldIndex = activeIndex;
        activeIndex = imageIndex;
        resetNextSlideTimer();

        if (oldIndex !== -1) {
            $('#numberButton' + (oldIndex + 1)).removeClass('active');
        }
        $('#numberButton' + (activeIndex + 1)).addClass('active');

        var photo = ep.photos[activeIndex];
        if (photo) {
            $('#navboxTitle').html(photo.title);
            $('#navboxLink').attr('href', photo.url).attr('title', photo.title);
            $('#navboxCommentsLink').attr('href', photo.commentsLink).attr('title', "Comments on e621");
        }

        slideBackgroundPhoto(activeIndex);

        if (isLastImage(activeIndex)) {
            getRedditImages();
        }
    };

    var animateNavigationBox = function (imageIndex) {
        var photo = ep.photos[imageIndex];
        $('#navboxTitle').html(photo.title);
        $('#navboxLink').attr('href', photo.url).attr('title', photo.title);
        $('#navboxCommentsLink').attr('href', photo.commentsLink).attr('title', "Comments on e621");
    };

    var slideBackgroundPhoto = function (imageIndex) {
        var photo = ep.photos[imageIndex];
        var divNode = $("<div />").addClass("clouds").css("display", "none");

        if (photo.isVideo) {
            var videoElement;

            if (imageCache[imageIndex] instanceof HTMLVideoElement) {
                videoElement = imageCache[imageIndex];
                videoElement.style.display = 'block';
            } else {
                videoElement = document.createElement('video');
                videoElement.src = photo.url;
                videoElement.preload = 'auto';
            }

            videoElement.muted = isVideoMuted;
            videoElement.autoplay = true;
            videoElement.loop = false;
            videoElement.setAttribute('playsinline', '');

            if (isVideoControls) {
                videoElement.setAttribute('controls', 'controls');
            } else {
                videoElement.removeAttribute('controls');
            }

            videoElement.className = 'webm';

            if (isRandomVideoStart) {
                var onTimeUpdate = function () {
                    if (videoElement.currentTime > 0) {
                        videoElement.removeEventListener('timeupdate', onTimeUpdate);
                        if (videoElement.duration && videoElement.duration > 1) {
                            videoElement.currentTime = Math.random() * (videoElement.duration - 1);
                        }
                    }
                };
                videoElement.addEventListener('timeupdate', onTimeUpdate);
            }

            divNode.append(videoElement);
            divNode.appendTo("#pictureSlider");

            setTimeout(function () {
                var playPromise = videoElement.play();
                if (playPromise !== undefined) {
                    playPromise.then(function () {
                        divNode.fadeIn(animationSpeed);
                    }).catch(function (err) {
                        console.log("Ошибка автоплея со звуком, пробуем запустить без звука:", err);
                        videoElement.muted = true;
                        videoElement.play();
                        divNode.fadeIn(animationSpeed);
                    });
                }
            }, 0);

        } else {
            divNode.css({
                'background-image': "url('" + photo.url + "')",
                'background-size': "contain",
                'background-position': "center",
                'background-repeat': "no-repeat"
            });
            divNode.appendTo("#pictureSlider");
            divNode.fadeIn(animationSpeed);
        }

        var oldDiv = $("#pictureSlider div").not(divNode);
        if (oldDiv.length > 0) {
            oldDiv.fadeOut(animationSpeed, function () {
                oldDiv.find('video').each(function () {
                    this.pause();
                    this.src = "";
                    this.load();
                    $(this).remove();
                });
                oldDiv.remove();
            });
        }

        setTimeout(function () {
            isAnimating = false;
        }, animationSpeed + 50);

        if (photo.isVideo) {
            var vid = divNode.find('video')[0];
            vid.onended = function () {
                if (isVideoLoopToTimer) {
                    this.play();
                } else {
                    if (shouldAutoNextSlide) nextSlide();
                }
            };
        }
    };

    var verifyNsfwMakesSense = function () {
        var nsfwImages = 0;
        for (var i = 0; i < ep.photos.length; i++) {
            if (ep.photos[i].over18) {
                nsfwImages += 1;
            }
        }

        if (0.8 < nsfwImages * 1.0 / ep.photos.length) {
            nsfw = true;
            $("#nsfw").prop("checked", nsfw);
        }
    };

    var tryConvertUrl = function (url) {
        if (url.indexOf('imgur.com') > 0 || url.indexOf('/gallery/') > 0) {
            if (url.indexOf('gifv') >= 0) {
                if (url.indexOf('i.') === 0) {
                    url = url.replace('imgur.com', 'i.imgur.com');
                }
                return url.replace('.gifv', '.gif');
            }

            if (url.indexOf('/a/') > 0 || url.indexOf('/gallery/') > 0) {
                return '';
            }

            return url.replace(/r\/[^ \/]+\/(\w+)/, '$1') + '.jpg';
        }

        return '';
    };

    var goodExtensions = ['.jpg', '.jpeg', '.gif', '.bmp', '.png', '.webm', '.mp4'];
    var isImageExtension = function (url) {
        var dotLocation = url.lastIndexOf('.');
        if (dotLocation < 0) {
            log("skipped no dot: " + url);
            return false;
        }
        var extension = url.substring(dotLocation).toLowerCase();

        return goodExtensions.indexOf(extension) >= 0;
    };

    var decodeUrl = function (url) {
        return decodeURIComponent(url.replace(/\+/g, " "));
    };

    ep.getRestOfUrl = function () {
        var regexS = "(/(?:(?:r/)|(?:imgur/a/)|(?:user/)|(?:domain/)|(?:search))[^&#?]*)[?]?(.*)";
        var regex = new RegExp(regexS);
        var results = regex.exec(window.location.href);
        if (results === null) {
            return ["", ""];
        } else {
            return [results[1], decodeUrl(results[2])];
        }
    };

    var failCleanup = function () {
        if (ep.photos.length > 0) {
            return;
        }
        $('#navboxTitle').text('');
        $('#recommend').css({ 'display': 'block' });
    };

    var getRedditImages = function () {
        if (noMoreData || ep.photos.length >= MAX_SLIDES) {
            loadingNextImages = false;
            return;
        }

        loadingNextImages = true;

        if (nsfw) {
            e621pRating = "rating:e";
        } else {
            e621pRating = "rating:s";
        }

        var isRandom = e621pTags.indexOf("order:random") !== -1;

        if (isRandom && typeof ep.maxPage === "undefined") {
            var cleanTags = e621pTags.split('+').filter(function (t) {
                return t && t.indexOf('order:') === -1 && t.indexOf('rating:') === -1;
            });

            if (cleanTags.length > 0) {
                $.ajax({
                    url: "https://e621.net/tags.json?search[name]=" + encodeURIComponent(cleanTags[0]),
                    dataType: 'json',
                    success: function (tagData) {
                        var postCount = (tagData && tagData[0]) ? tagData[0].post_count : 1000;
                        ep.maxPage = Math.min(750, Math.ceil(postCount / 320));
                        if (ep.maxPage < 1) ep.maxPage = 1;

                        loadingNextImages = false;
                        getRedditImages();
                    },
                    error: function () {
                        ep.maxPage = 750;
                        loadingNextImages = false;
                        getRedditImages();
                    },
                    timeout: 3000
                });
                return;
            } else {
                ep.maxPage = 750;
            }
        }

        var pageParam = "";
        var queryTags = e621pTags;
        var randomPage = 1;

        if (isRandom) {
            queryTags = e621pTags.replace(/\+?order:random\+?/g, "").replace(/\+?order:\w+\+?/g, "");
            randomPage = Math.floor(Math.random() * ep.maxPage) + 1;
            pageParam = "&page=" + randomPage;
        } else if (e621pAfterId !== 0) {
            pageParam = "&page=" + (e621pDescending ? "b" : "a") + e621pAfterId;
        }

        // Запрашиваем максимальными пачками (по 320 штук)
        // mode=extended нужен в e621 API v2, чтобы сохранялись категории тегов (tags.artist)
        var fetchLimit = 320;
        var jsonUrl = "https://e621.net/posts.json?tags=" + e621pRating + "+" + queryTags + "&limit=" + fetchLimit + "&mode=extended" + pageParam;

        var failedAjax = function (data) {
            console.log("Failed ajax.");
            loadingNextImages = false;
            if (ep.photos.length === 0) failCleanup();
        };

        var handleData = function (data) {
            // API v2 возвращает массив напрямую [...], а v1 возвращал { posts: [...] }
            var posts = Array.isArray(data) ? data : (data && Array.isArray(data.posts) ? data.posts : []);

            if (posts.length === 0) {
                if (isRandom && ep.maxPage > 1) {
                    ep.maxPage = Math.max(1, Math.min(ep.maxPage, randomPage - 1));
                    loadingNextImages = false;
                    getRedditImages();
                    return;
                }
                if (ep.photos.length === 0) alert("No data from this url :(");
                loadingNextImages = false;
                return;
            }

            if (posts.length < fetchLimit) {
                if (isRandom) {
                    ep.maxPage = randomPage;
                } else {
                    noMoreData = true;
                }
            }

            if (isRandom) {
                posts = shuffle(posts);
            }

            $.each(posts, function (i, item) {
                if (loadedIds.has(item.id)) return;
                loadedIds.add(item.id);

                if (ep.photos.length >= MAX_SLIDES) return;

                var isOver18 = (item.rating == "e" || item.rating == "q" || item.rating == "explicit" || item.rating == "questionable");

                if (e621pAfterId === 0) e621pAfterId = item.id;
                if (e621pDescending) {
                    if (item.id < e621pAfterId) e621pAfterId = item.id;
                } else {
                    if (item.id > e621pAfterId) e621pAfterId = item.id;
                }

                // API v2: files.original.url, API v1: file.url
                var fileUrl = null;
                if (item.files && item.files.original && item.files.original.url) {
                    fileUrl = item.files.original.url;
                } else if (item.file && item.file.url) {
                    fileUrl = item.file.url;
                }

                if (!fileUrl) return;

                var artistTitle = 'Unknown Artist';
                if (item.tags && Array.isArray(item.tags.artist) && item.tags.artist.length > 0) {
                    artistTitle = item.tags.artist.join(', ');
                }

                addImageSlide({
                    url: fileUrl,
                    title: artistTitle,
                    over18: isOver18,
                    subreddit: "",
                    commentsLink: "https://e621.net/posts/" + item.id
                });
            });

            if (activeIndex == -1 && ep.photos.length > 0) {
                startAnimation(0);
            }

            loadingNextImages = false;

            if (!noMoreData && ep.photos.length < MAX_SLIDES) {
                setTimeout(getRedditImages, 2000);
            }
        };

        $.ajax({
            url: jsonUrl,
            dataType: 'json',
            success: handleData,
            error: failedAjax,
            404: failedAjax,
            timeout: 5000
        });
    };

    var setupUrls = function () {
        ep.urlData = ep.getRestOfUrl();
        ep.subredditUrl = ep.urlData[0];
        getVars = ep.urlData[1];

        if (getVars.length > 0) {
            getVarsQuestionMark = "?" + getVars;
        } else {
            getVarsQuestionMark = "";
        }

        $('#subredditUrl').html("<a href='https://www.e621.net'> E621.net</a>");
        document.title = "e621p - " + (e621pTags ? e621pTags : "Latest");
    };

    ep.redditBaseUrl = "http://www.reddit.com";
    if (location.protocol === 'https:') {
        ep.redditBaseUrl = "https://www.reddit.com";
    }

    var getVars;

    var saveSetting = function (key, value) {
        try {
            localStorage.setItem(key, value);
        } catch (e) {
            setCookie(key, value, cookieDays);
        }
    };

    var loadSetting = function (key, defaultValue) {
        try {
            var value = localStorage.getItem(key);
            if (value === null) {
                var cookieVal = getCookie(key);
                return cookieVal !== undefined ? cookieVal : defaultValue;
            }
            return value;
        } catch (e) {
            var cookieVal = getCookie(key);
            return cookieVal !== undefined ? cookieVal : defaultValue;
        }
    };

    initState();
    setupUrls();

    ep.foundOneImage = false;

    getRedditImages();

    var currentTagsArray = [];
    var isRandomOrderActive = false;

    function initTagsUI() {
        var rawTags = e621pTags.replace(/\+/g, ' ');
        var parsedTags = rawTags.split(' ').filter(function (t) { return t.trim() !== ''; });

        var randomIdx = parsedTags.indexOf('order:random');
        if (randomIdx !== -1) {
            isRandomOrderActive = true;
            parsedTags.splice(randomIdx, 1);
        }

        currentTagsArray = parsedTags;
        $('#randomOrderToggle').prop('checked', isRandomOrderActive);
        renderTagsUI();

        $('#addTagBtn').click(function () {
            var val = $('#newTagInput').val().trim().toLowerCase();
            if (val && currentTagsArray.indexOf(val) === -1) {
                currentTagsArray.push(val);
                $('#newTagInput').val('');
                renderTagsUI();
            }
        });

        $('#newTagInput').keypress(function (e) {
            if (e.which == 13) {
                $('#addTagBtn').click();
            }
        });

        $('#randomOrderToggle').change(function () {
            isRandomOrderActive = $(this).is(':checked');
        });

        $('#applyTagsBtn').click(function () {
            var finalTags = currentTagsArray.slice();

            if (isRandomOrderActive) {
                finalTags.push('order:random');
            }

            var tagsString = finalTags.join('+');
            var newUrl = window.location.pathname + '?tags=' + tagsString + '&limit=' + e621pLimit;
            window.location.href = newUrl;
        });
    }

    function renderTagsUI() {
        var container = $('#activeTagsList');
        container.empty();

        if (currentTagsArray.length === 0) {
            container.html('<span style="color:#888; font-size:12px; font-style:italic;">No tags (showing Latest)</span>');
            return;
        }

        $.each(currentTagsArray, function (index, tag) {
            var chip = $('<div class="tag-chip"></div>').text(tag);
            var closeBtn = $('<span class="remove-tag">✕</span>').click(function () {
                currentTagsArray.splice(index, 1);
                renderTagsUI();
            });
            chip.append(closeBtn);
            container.append(chip);
        });
    }

    initTagsUI();

    window.slideNext = function () {
        nextSlide();
    };
});