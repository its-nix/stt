// Run before styles load so the saved theme is applied on the first paint.
try{document.documentElement.dataset.theme=localStorage.getItem('nix-theme')==='light'?'light':'dark';}
catch{document.documentElement.dataset.theme='dark';}
