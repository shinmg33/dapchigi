// Persist canonical paths in notebooks, manifests and CacheStorage across host changes.
(function(root){
  const split = location.hostname==='shinmg33.github.io' && location.pathname.startsWith('/dapchigi/');
  const prefix='/dapchigi-media/';
  root.SCHAssets={
    path: src=>split && typeof src==='string' && src.startsWith('assets/img/') ? prefix+src : src,
    key: src=>split && src.startsWith(prefix+'assets/img/') ? src.slice(prefix.length) : src,
    external: path=>split && path.startsWith(prefix+'assets/img/')
  };
})(globalThis);
