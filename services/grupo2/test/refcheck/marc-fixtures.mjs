// RC-07. Reduced SIB downloads, 2026-12-28. Recover the public record using
// https://sib.ucab.edu.ve/cgi-bin/koha/opac-detail.pl?biblionumber=<id>.
// Removed holdings other than shelf marks and replaced link targets. Do not use
// these reduced files for hashing or checking availability of the live originals.
export const controls = {
  "66807": [
    "Ambiente de evaluación de arquitecturas de software",
    "Marín Carvajal, Andreína",
    2003,
    "TESIS II2003 M37",
    "Grimán, Anna Cecilia",
    "Ing. Informática"
  ],
  "71393": [
    "Diseño y construcción de un robot autónomo con el módulo RCX 1.0 para ambientes no predeterminados",
    "Carrasquero Zambrano, Oscar Hecfran",
    2002,
    "TESIS II2002 C3",
    "Pereira, Wilmer E",
    "Ing. Informática"
  ],
  "76549": [
    "Instrumento audiovisual inteligente (Intelligent Grafikton)",
    "Rosales Q., Carlos E",
    2004,
    "TESIS II2004 R6",
    "Pereira, Wilmer",
    "Ing. Informática"
  ],
  "106191": [
    "Sistema V3 de automatización y gestión de procesos relacionados con encomiendas para la empresa MRW",
    "Tamayo, Daniela",
    2016,
    "TESIS II2016 T8",
    "Pereira, Wilmer",
    "Lic. Ingeniería Informática"
  ],
  "223667": [
    "El uso de ambientes virtuales para la enseñanza de las matemáticas en las universidades ecuatorianas: Desarrollo y validación de un modelo para el área de ingeniería",
    "Valencia Martínez, Nelly América",
    2023,
    "TESIS DED2023 V3",
    "Perdomo Pacheco, Argenis José",
    "Doctorado en Educación"
  ]
};

export const samples = {
  '106191': `<?xml version='1.0' encoding='utf-8'?>
<record xmlns="http://www.loc.gov/MARC21/slim">
  <datafield tag="999" ind1=" " ind2=" ">
    <subfield code="c">106191</subfield>
    <subfield code="d">106191</subfield>
  </datafield>
  <controlfield tag="001">AAT1992</controlfield>
  <controlfield tag="008">160722 2016    ve a            1   spadd</controlfield>
  <datafield tag="041" ind1=" " ind2=" ">
    <subfield code="a">spa</subfield>
  </datafield>
  <datafield tag="099" ind1=" " ind2=" ">
    <subfield code="k">TESIS</subfield>
    <subfield code="a">II2016</subfield>
    <subfield code="b">T8</subfield>
  </datafield>
  <datafield tag="100" ind1=" " ind2=" ">
    <subfield code="a">Tamayo, Daniela</subfield>
    <subfield code="e">Tesista</subfield>
  </datafield>
  <datafield tag="245" ind1=" " ind2=" ">
    <subfield code="a">Sistema V3 de automatización y gestión de procesos relacionados con encomiendas para la empresa MRW</subfield>
    <subfield code="c">/Daniela Tamayo ; tutor Wilmer Pereira</subfield>
  </datafield>
  <datafield tag="260" ind1=" " ind2=" ">
    <subfield code="c">2016.</subfield>
  </datafield>
  <datafield tag="300" ind1=" " ind2=" ">
    <subfield code="a">92 h.</subfield>
    <subfield code="b">il.</subfield>
    <subfield code="c">28 cm</subfield>
  </datafield>
  <datafield tag="502" ind1=" " ind2=" ">
    <subfield code="a">Tesis de grado</subfield>
    <subfield code="b">Lic. Ingeniería Informática</subfield>
    <subfield code="c">Universidad Católica Andrés Bello</subfield>
    <subfield code="d">2016</subfield>
    <subfield code="e">Facultad de Ingeniería</subfield>
    <subfield code="f">Escuela de Ingeniería Informática</subfield>
  </datafield>
  <datafield tag="700" ind1=" " ind2=" ">
    <subfield code="a">Pereira, Wilmer</subfield>
    <subfield code="e">tutor</subfield>
  </datafield>
  <datafield tag="710" ind1=" " ind2=" ">
    <subfield code="a">Universidad Católica Andrés Bello (Venezuela)</subfield>
  </datafield>
  <datafield tag="856" ind1=" " ind2=" ">
    <subfield code="3">Ver tesis en pdf. </subfield>
    <subfield code="u">https://example.invalid/resource</subfield>
    <subfield code="y">Tesis digitalizada</subfield>
  </datafield>
  <datafield tag="952" ind1=" " ind2=" ">
    <subfield code="o">TESIS II2016 T8</subfield>
  </datafield>
</record>`,
  '223667': `<?xml version='1.0' encoding='utf-8'?>
<record xmlns="http://www.loc.gov/MARC21/slim">
  <datafield tag="999" ind1=" " ind2=" ">
    <subfield code="c">223667</subfield>
    <subfield code="d">223667</subfield>
  </datafield>
  <controlfield tag="001">AAX6133</controlfield>
  <controlfield tag="008">230504s2023    ve ad    bs 000 1 0pspa d</controlfield>
  <datafield tag="041" ind1=" " ind2=" ">
    <subfield code="a">spa</subfield>
  </datafield>
  <datafield tag="099" ind1=" " ind2=" ">
    <subfield code="k">TESIS</subfield>
    <subfield code="a">DED2023</subfield>
    <subfield code="b">V3</subfield>
  </datafield>
  <datafield tag="100" ind1=" " ind2=" ">
    <subfield code="a">Valencia Martínez, Nelly América</subfield>
    <subfield code="e">Tesista</subfield>
  </datafield>
  <datafield tag="245" ind1=" " ind2=" ">
    <subfield code="a">El uso de ambientes virtuales para la enseñanza de las matemáticas en las universidades ecuatorianas : </subfield>
    <subfield code="b">Desarrollo y validación de un modelo para el área de ingeniería / </subfield>
    <subfield code="c">Nelly América Valencia Martínez ; tutor Argenis josé Perdomo Pacheco</subfield>
  </datafield>
  <datafield tag="264" ind1=" " ind2=" ">
    <subfield code="c">2023.</subfield>
  </datafield>
  <datafield tag="300" ind1=" " ind2=" ">
    <subfield code="a">1 recurso en línea. xviii, 295 h. </subfield>
  </datafield>
  <datafield tag="502" ind1=" " ind2=" ">
    <subfield code="a">Tesis de grado</subfield>
    <subfield code="b">(Doctorado en Educación) --</subfield>
    <subfield code="c">Universidad Católica Andrés Bello,</subfield>
    <subfield code="e">Dirección General de los Estudios de Postgrado,</subfield>
    <subfield code="f">Área de Humanidades y Educación</subfield>
    <subfield code="d">2023.</subfield>
  </datafield>
  <datafield tag="700" ind1=" " ind2=" ">
    <subfield code="a">Perdomo Pacheco, Argenis José</subfield>
    <subfield code="e">tutor</subfield>
  </datafield>
  <datafield tag="710" ind1=" " ind2=" ">
    <subfield code="a">Universidad Católica Andrés Bello (Venezuela)</subfield>
  </datafield>
  <datafield tag="856" ind1=" " ind2=" ">
    <subfield code="3">Ver Tesis en pdf - </subfield>
    <subfield code="y">Texto Completo</subfield>
    <subfield code="u">https://example.invalid/resource</subfield>
  </datafield>
  <datafield tag="952" ind1=" " ind2=" ">
    <subfield code="o">TESIS DED2023 V3</subfield>
  </datafield>
</record>`,
  '66807': `<?xml version='1.0' encoding='utf-8'?>
<record xmlns="http://www.loc.gov/MARC21/slim">
  <datafield tag="999" ind1=" " ind2=" ">
    <subfield code="c">66807</subfield>
    <subfield code="d">66807</subfield>
  </datafield>
  <controlfield tag="001">AAP9343</controlfield>
  <controlfield tag="008">031201         ve              1   spa</controlfield>
  <datafield tag="041" ind1=" " ind2=" ">
    <subfield code="a">spa</subfield>
  </datafield>
  <datafield tag="099" ind1=" " ind2=" ">
    <subfield code="k">TESIS</subfield>
    <subfield code="a">II2003</subfield>
    <subfield code="b">M37</subfield>
  </datafield>
  <datafield tag="100" ind1=" " ind2=" ">
    <subfield code="a">Marín Carvajal, Andreína</subfield>
  </datafield>
  <datafield tag="245" ind1=" " ind2=" ">
    <subfield code="a">Ambiente de evaluación de arquitecturas de software / </subfield>
    <subfield code="c">Andreína Marín Carvajal; tutor Anna Cecilia Grimán</subfield>
  </datafield>
  <datafield tag="260" ind1=" " ind2=" ">
    <subfield code="c">2003.</subfield>
  </datafield>
  <datafield tag="300" ind1=" " ind2=" ">
    <subfield code="a">2 v. : </subfield>
    <subfield code="b">il. ; </subfield>
    <subfield code="c">28 cm.</subfield>
  </datafield>
  <datafield tag="502" ind1=" " ind2=" ">
    <subfield code="a">Tesis de grado</subfield>
    <subfield code="b">Ing. Informática</subfield>
    <subfield code="c">Universidad Católica Andrés Bello</subfield>
    <subfield code="d">2003</subfield>
    <subfield code="e">Facultad de Ingeniería</subfield>
    <subfield code="f">Escuela de Ingeniería Informática</subfield>
  </datafield>
  <datafield tag="700" ind1=" " ind2=" ">
    <subfield code="a">Grimán, Anna Cecilia</subfield>
    <subfield code="e">tutor</subfield>
  </datafield>
  <datafield tag="856" ind1=" " ind2=" ">
    <subfield code="3">Ver Vol.1 en pdf</subfield>
    <subfield code="u">https://example.invalid/resource</subfield>
  </datafield>
  <datafield tag="856" ind1=" " ind2=" ">
    <subfield code="3">Ver Vol.2 en pdf</subfield>
    <subfield code="u">https://example.invalid/resource</subfield>
  </datafield>
  <datafield tag="952" ind1=" " ind2=" ">
    <subfield code="o">TESIS II2003 M37</subfield>
  </datafield>
  <datafield tag="952" ind1=" " ind2=" ">
    <subfield code="o">TESIS II2003 M37</subfield>
  </datafield>
</record>`,
  '71393': `<?xml version='1.0' encoding='utf-8'?>
<record xmlns="http://www.loc.gov/MARC21/slim">
  <datafield tag="999" ind1=" " ind2=" ">
    <subfield code="c">71393</subfield>
    <subfield code="d">71393</subfield>
  </datafield>
  <controlfield tag="001">AAP6969</controlfield>
  <controlfield tag="008">201104b           ||||| |||| 00| 0 eng d</controlfield>
  <datafield tag="041" ind1=" " ind2=" ">
    <subfield code="a">spa</subfield>
  </datafield>
  <datafield tag="099" ind1=" " ind2=" ">
    <subfield code="k">TESIS</subfield>
    <subfield code="a">II2002</subfield>
    <subfield code="b">C3</subfield>
  </datafield>
  <datafield tag="100" ind1=" " ind2=" ">
    <subfield code="a">Carrasquero Zambrano, Oscar Hecfran</subfield>
  </datafield>
  <datafield tag="245" ind1=" " ind2=" ">
    <subfield code="a">Diseño y construcción de un robot autónomo con el módulo RCX  1.0 para ambientes no predeterminados / </subfield>
    <subfield code="c">Oscar Hecfran Carrasquero Zambrano, Eduardo Filacchiones Mc Master ; tutor Wilmer E. Pereira</subfield>
  </datafield>
  <datafield tag="260" ind1=" " ind2=" ">
    <subfield code="c">2002.</subfield>
  </datafield>
  <datafield tag="300" ind1=" " ind2=" ">
    <subfield code="a">70 h. : </subfield>
    <subfield code="b">il. ; </subfield>
    <subfield code="c">28 cm.</subfield>
  </datafield>
  <datafield tag="502" ind1=" " ind2=" ">
    <subfield code="a">Tesis de grado </subfield>
    <subfield code="b">(Ing. Informática) -- </subfield>
    <subfield code="c">Universidad Católica  Andrés Bello, </subfield>
    <subfield code="d">2002.</subfield>
    <subfield code="e">Facultad de Ingeniería, </subfield>
    <subfield code="f">Escuela de Ingeniería Informática, </subfield>
  </datafield>
  <datafield tag="700" ind1=" " ind2=" ">
    <subfield code="a">Filacchione Mc Master, Eduardo</subfield>
  </datafield>
  <datafield tag="700" ind1=" " ind2=" ">
    <subfield code="a">Pereira, Wilmer E.</subfield>
    <subfield code="e">tutor</subfield>
  </datafield>
  <datafield tag="710" ind1=" " ind2=" ">
    <subfield code="a">Universidad Católica Andrés Bello (Venezuela)</subfield>
  </datafield>
  <datafield tag="952" ind1=" " ind2=" ">
    <subfield code="o">TESIS II2002 C3</subfield>
  </datafield>
</record>`,
  '76549': `<?xml version='1.0' encoding='utf-8'?>
<record xmlns="http://www.loc.gov/MARC21/slim">
  <controlfield tag="001">AAQ2322</controlfield>
  <controlfield tag="008">050301s2004    ve a   ==b   ==01 0=spadd</controlfield>
  <datafield tag="099" ind1=" " ind2=" ">
    <subfield code="k">TESIS</subfield>
    <subfield code="a">II2004</subfield>
    <subfield code="b">R6</subfield>
  </datafield>
  <datafield tag="100" ind1=" " ind2=" ">
    <subfield code="a">Rosales Q., Carlos E.</subfield>
  </datafield>
  <datafield tag="245" ind1=" " ind2=" ">
    <subfield code="a">Instrumento audiovisual inteligente (Intelligent Grafikton)</subfield>
    <subfield code="c">/Carlos E. Rosales Q. ; tutor Wilmer Pereira</subfield>
  </datafield>
  <datafield tag="260" ind1=" " ind2=" ">
    <subfield code="c">2004.</subfield>
  </datafield>
  <datafield tag="300" ind1=" " ind2=" ">
    <subfield code="a">71, [11] h.</subfield>
    <subfield code="b">il. (col.)</subfield>
    <subfield code="c">28 cm.</subfield>
  </datafield>
  <datafield tag="502" ind1=" " ind2=" ">
    <subfield code="a">Tesis de grado</subfield>
    <subfield code="b">Ing. Informática</subfield>
    <subfield code="c">Universidad Católica Andrés Bello</subfield>
    <subfield code="d">2004</subfield>
    <subfield code="e">Facultad de Ingeniería</subfield>
    <subfield code="f">Escuela de Ingeniería Informática</subfield>
  </datafield>
  <datafield tag="700" ind1=" " ind2=" ">
    <subfield code="a">Pereira, Wilmer</subfield>
    <subfield code="e">tutor</subfield>
  </datafield>
  <datafield tag="710" ind1=" " ind2=" ">
    <subfield code="a">Universidad Católica Andrés Bello (Venezuela)</subfield>
  </datafield>
  <datafield tag="999" ind1=" " ind2=" ">
    <subfield code="c">76549</subfield>
    <subfield code="d">76549</subfield>
  </datafield>
  <datafield tag="952" ind1=" " ind2=" ">
    <subfield code="o">TESIS II2004 R6</subfield>
  </datafield>
</record>`,
};
