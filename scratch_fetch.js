const cheerio = require('cheerio');
const https = require('https');

https.get('https://afx.kwayisi.org/gse/', (res) => {
  let data = '';
  res.on('data', (chunk) => data += chunk);
  res.on('end', () => {
    const $ = cheerio.load(data);
    $('table tbody tr').each((i, row) => {
      const cols = $(row).find('td');
      if (cols.length >= 4 && $(row).find('td').eq(0).text().trim() === 'MTNGH') {
         const arr = [];
         cols.each((j, col) => arr.push($(col).text().trim()));
         console.log(arr);
      }
    });
  });
});
