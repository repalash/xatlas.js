mergeInto(LibraryManager.library, {
    onAtlasProgress: function(mode, progress) {
        // Quoted: the name must survive closure compiler (--closure 1).
        if(Module['onAtlasProgress']) Module['onAtlasProgress'](mode, progress);
    }
});
