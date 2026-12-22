package com.poms.service;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.interactive.action.PDActionURI;
import org.apache.pdfbox.pdmodel.interactive.annotation.PDAnnotationLink;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;

import static org.assertj.core.api.Assertions.assertThat;

class LinkedInTest {

    @Test
    void oneFormForEveryWayOfWritingIt() {
        for (String s : new String[]{"linkedin.com/in/ali-hassan", "www.linkedin.com/in/ali-hassan/", "https://eg.linkedin.com/in/ali-hassan?trk=a", "http://linkedin.com/in/ali-hassan/details/skills"})
            assertThat(LinkedIn.clean(s)).as(s).isEqualTo("https://www.linkedin.com/in/ali-hassan");
        for (String s : new String[]{null, "", "ali-hassan", "linkedin.com/company/x", "https://notlinkedin.com/in/ali", "https://linkedin.com.evil.test/in/ali", "javascript:linkedin.com/in/ali"})
            assertThat(LinkedIn.clean(s)).as(String.valueOf(s)).isNull();
        assertThat(LinkedIn.inText("Cairo | linkedin.com/in/ali-hassan. Java")).isEqualTo("https://www.linkedin.com/in/ali-hassan");
        assertThat(LinkedIn.inText("www.linkedin.com/in/ali-\nhassan-12 (LinkedIn)")).isEqualTo("https://www.linkedin.com/in/ali-hassan-12");
    }

    /** Laid out like LinkedIn's own PDF: a narrow side column first, then the name in the largest letters. */
    @Test
    void linkedInsOwnPdf() throws Exception {
        byte[] pdf;
        try (PDDocument d = new PDDocument(); ByteArrayOutputStream o = new ByteArrayOutputStream()) {
            PDPage p = new PDPage(PDRectangle.A4);
            d.addPage(p);
            var f = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
            try (PDPageContentStream c = new PDPageContentStream(d, p)) {
                Object[][] rows = {{13f, 30f, 780f, "Contact"}, {10f, 30f, 760f, "www.linkedin.com/in/jana-"}, {10f, 30f, 748f, "pixel-1 (LinkedIn)"}, {13f, 30f, 720f, "Top Skills"},
                        {10f, 30f, 700f, "Kafka"}, {10f, 30f, 686f, "Event Sourcing"}, {26f, 220f, 660f, "Jana Pixel"}, {12f, 220f, 640f, "Backend Developer | Java | AWS"}, {12f, 220f, 620f, "Cairo, Egypt"}};
                for (Object[] r : rows) { c.beginText(); c.setFont(f, (float) r[0]); c.newLineAtOffset((float) r[1], (float) r[2]); c.showText((String) r[3]); c.endText(); }
            }
            d.save(o);
            pdf = o.toByteArray();
        }
        String text;
        try (PDDocument d = org.apache.pdfbox.Loader.loadPDF(pdf)) { text = new org.apache.pdfbox.text.PDFTextStripper().getText(d); }
        LinkedInPdf.Profile r = LinkedInPdf.read(pdf, text);
        assertThat(r.name()).isEqualTo("Jana Pixel");
        assertThat(r.headline()).isEqualTo("Backend Developer");
        assertThat(r.skills()).containsExactly("Kafka", "Event Sourcing");
        assertThat(LinkedIn.inFile("Profile.pdf", pdf, text)).isEqualTo("https://www.linkedin.com/in/jana-pixel-1");
        assertThat(LinkedInPdf.read(pdf, "An ordinary CV, linkedin.com/in/jana")).isNull();
    }

    @Test
    void aLinkBehindAWordCounts() throws Exception {
        try (PDDocument d = new PDDocument(); ByteArrayOutputStream o = new ByteArrayOutputStream()) {
            PDPage p = new PDPage();
            PDAnnotationLink l = new PDAnnotationLink();
            PDActionURI u = new PDActionURI();
            u.setURI("https://www.linkedin.com/in/hidden-link/");
            l.setAction(u);
            l.setRectangle(new PDRectangle(10, 10, 50, 10));
            p.getAnnotations().add(l);
            p.setAnnotations(java.util.List.of(l));
            d.addPage(p);
            d.save(o);
            assertThat(LinkedIn.inFile("cv.pdf", o.toByteArray(), "LinkedIn")).isEqualTo("https://www.linkedin.com/in/hidden-link");
        }
    }
}
