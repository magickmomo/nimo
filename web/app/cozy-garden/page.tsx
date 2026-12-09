import type {Metadata} from "next";
import ShopCornerPreview from "../shop-corner/shop-corner-preview";

export const metadata:Metadata={
  title:"The whole garden · Nimo’s Garden",
  description:"A visual-only study of Nimo’s full garden with woodland landscaping and soft dirt paths.",
  robots:{index:false,follow:false},
};

export default function CozyGardenPage(){return <ShopCornerPreview full/>;}
