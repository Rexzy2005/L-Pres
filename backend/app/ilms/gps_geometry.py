"""Bounded WGS84 geometry for simple GPS paddocks, without an extra GIS service."""
from math import asin, cos, hypot, isfinite, radians, sin, sqrt

EARTH_M = 6_371_008.8
# Across a farm-sized ring this local projection is stable; do not silently
# reinterpret rings that span countries, poles, or the antimeridian.
MAX_SPAN_M = 200_000
EPSILON = 1e-7

def normalize_lon(lon):
    return (lon + 180) % 360 - 180

def distance_m(lat1, lon1, lat2, lon2):
    dlat, dlon = radians(lat2-lat1), radians(normalize_lon(lon2-lon1))
    a = sin(dlat/2)**2 + cos(radians(lat1))*cos(radians(lat2))*sin(dlon/2)**2
    return 2*EARTH_M*asin(min(1.0,sqrt(max(0,a))))

def project(lat,lon,origin_lat,origin_lon):
    return (EARTH_M*radians(normalize_lon(lon-origin_lon))*cos(radians(origin_lat)),
            EARTH_M*radians(lat-origin_lat))

def _cross(a,b,c):
    return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])

def _on_segment(a,b,c):
    return (abs(_cross(a,b,c))<=EPSILON and
            min(a[0],b[0])-EPSILON<=c[0]<=max(a[0],b[0])+EPSILON and
            min(a[1],b[1])-EPSILON<=c[1]<=max(a[1],b[1])+EPSILON)

def _intersect(a,b,c,d):
    m,n,s,t=_cross(a,b,c),_cross(a,b,d),_cross(c,d,a),_cross(c,d,b)
    return ((m>EPSILON and n<-EPSILON or n>EPSILON and m<-EPSILON) and
            (s>EPSILON and t<-EPSILON or t>EPSILON and s<-EPSILON)) or any((
                _on_segment(a,b,c),_on_segment(a,b,d),_on_segment(c,d,a),_on_segment(c,d,b)))

def _ring_xy(ring):
    lon,lat=ring[0]
    return [project(p[1],p[0],lat,lon) for p in ring]

def validate_ring(ring):
    if not 4<=len(ring)<=101 or ring[0]!=ring[-1] or len(set(map(tuple,ring[:-1])))!=len(ring)-1:
        raise ValueError("Use one closed ring with 4 to 101 points and no repeated vertices.")
    for lon,lat in ring:
        if not (isfinite(lon) and isfinite(lat) and -180<=lon<=180 and -85<=lat<=85):
            raise ValueError("Use finite [longitude, latitude] pairs within collar limits.")
    if max(p[0] for p in ring)-min(p[0] for p in ring)>=180:
        raise ValueError("Polygons cannot span the antimeridian.")
    xy=_ring_xy(ring)
    if hypot(max(p[0] for p in xy)-min(p[0] for p in xy),max(p[1] for p in xy)-min(p[1] for p in xy))>MAX_SPAN_M:
        raise ValueError("The maximum polygon span is 200 km.")
    edge_count=len(xy)-1
    for i in range(edge_count):
        a,b,c=xy[(i-1)%edge_count],xy[i],xy[i+1]
        if _on_segment(a,b,c) or _on_segment(b,c,a):
            raise ValueError("Adjacent polygon edges cannot retrace each other.")
        for j in range(i+2,edge_count):
            if i==0 and j==edge_count-1:
                continue
            if _intersect(xy[i],xy[i+1],xy[j],xy[j+1]):
                raise ValueError("Polygon edges cannot cross or touch.")
    area=abs(sum(xy[i][0]*xy[i+1][1]-xy[i+1][0]*xy[i][1] for i in range(edge_count)))/2
    if area<1:
        raise ValueError("The polygon must enclose at least one square metre.")

def _segment_distance(x,y,a,b):
    dx,dy=b[0]-a[0],b[1]-a[1]
    frac=max(0,min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)))
    return hypot(x-(a[0]+frac*dx), y-(a[1]+frac*dy))

def signed_distance(fence, latitude, longitude):
    if fence.shape=="circle":
        return distance_m(fence.latitude,fence.longitude,latitude,longitude)-fence.radius_m
    ring=fence.boundary["coordinates"][0]
    lon,lat=ring[0]
    x,y=project(latitude,longitude,lat,lon)
    xy=_ring_xy(ring)
    inside=False
    nearest=float("inf")
    for a,b in zip(xy,xy[1:]):
        nearest=min(nearest,_segment_distance(x,y,a,b))
        if (a[1]>y)!=(b[1]>y) and x < a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]):
            inside=not inside
    return -nearest if inside else nearest

def classify(distance, accuracy, tolerance):
    """Uncertainty is not an inside/safe result; both error and margin matter."""
    if accuracy is None or not isfinite(accuracy) or accuracy<0:
        return None,None
    band=accuracy+tolerance
    if distance<-band:return "inside",band
    if distance>band:return "outside",band
    return None,band
