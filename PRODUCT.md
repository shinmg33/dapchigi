# SCH library

Korean medical-school study app, formerly 답치기. Students solve school exam questions, review mistakes without seeing the answer first, save notes, and follow a single relevant KMLE theory link. It is used on a computer, phone, and tablet, often for long reading sessions. The existing content includes 9,178 questions and 711 theory chapters in a separate library.

Success means choosing a subject and exam range quickly, concentrating on the question, and continuing study on another device. Source questions/explanations remain available on demand. Google sign-in is optional; local and downloaded offline study must keep working.

The user authorized the SCH library name, UI refinement using UI UX Pro Max, Impeccable and Vercel Web Interface Guidelines, and cross-device persistence of study selections. Existing question IDs, saved work, Firebase identity, published URL and PWA installation identity must survive the change. No content rewrite or framework migration is in this change.

Implementation: static HTML, CSS and JavaScript, service worker, Firebase Auth/Firestore, GitHub Pages. Shipping assets must remain below 1 GB. No external font request or new runtime framework. Menu expansion, dialogs, chat size and device-local API keys remain local.
